import { browserService } from './browserService';

export interface WebResearch {
  url: string;
  title: string;
  description: string;
  /** A real image from the page (logo, avatar, social image). */
  image: string;
  /** Dominant brand color found in the image, as #rrggbb. */
  color: string;
  /** A softer second color for gradients and accents. */
  accent: string;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function metaContent(html: string, names: string[]): string {
  for (const name of names) {
    const re = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*>`,
      'i'
    );
    const tag = html.match(re)?.[0];
    if (!tag) continue;
    const content = tag.match(/content=["']([^"']+)["']/i)?.[1];
    if (content && content.trim()) return decodeEntities(content.trim());
  }
  return '';
}

function isHexColor(value: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
}

function expandHex(value: string): string {
  const hex = value.trim().toLowerCase();
  if (hex.length === 4) return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  return hex;
}

function shift(hex: string, amount: number): string {
  const num = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((num >> 16) & 255) + amount);
  const g = clamp(((num >> 8) & 255) + amount);
  const b = clamp((num & 255) + amount);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function paletteForColor(hex: string): 'violet' | 'blue' | 'emerald' | 'rose' | 'amber' | 'slate' {
  const num = parseInt(hex.slice(1), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 24) return 'slate';
  if (g >= r && g >= b) return 'emerald';
  if (b >= r && b >= g) return r > 120 && b > 140 ? 'violet' : 'blue';
  if (r > 190 && g < 130) return 'rose';
  return 'amber';
}

/** Reads the main vivid color of an image with a headless page canvas. */
async function dominantColor(imageUrl: string): Promise<string> {
  try {
    const res = await fetch(imageUrl, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; LurkBot/1.0)' } });
    if (!res.ok) return '';
    const type = res.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(type)) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4_000_000) return '';
    const dataUrl = `data:${type};base64,${buf.toString('base64')}`;
    let hex = '';
    await browserService.withIsolatedPage(async (page) => {
      await page.setContent('<!DOCTYPE html><html><body></body></html>');
      hex =
        (await page.evaluate(async (src) => {
          const img = new Image();
          await new Promise<void>((ok, bad) => {
            img.onload = () => ok();
            img.onerror = () => bad(new Error('image failed'));
            img.src = src;
          });
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 64;
          const ctx = c.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(img, 0, 0, 64, 64);
          const d = ctx.getImageData(0, 0, 64, 64).data;
          // Group vivid pixels by hue and take the biggest group, so a logo's
          // main color wins instead of an average of mixed colors.
          const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, n: 0 }));
          for (let i = 0; i < d.length; i += 4) {
            const R = d[i], G = d[i + 1], B = d[i + 2], A = d[i + 3];
            if (A < 128) continue;
            const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
            if (mx - mn < 45 || mx < 70) continue;
            let hue = 0;
            const delta = mx - mn;
            if (mx === R) hue = ((G - B) / delta) % 6;
            else if (mx === G) hue = (B - R) / delta + 2;
            else hue = (R - G) / delta + 4;
            hue = (hue * 60 + 360) % 360;
            const bucket = buckets[Math.floor(hue / 30) % 12];
            bucket.r += R; bucket.g += G; bucket.b += B; bucket.n++;
          }
          let best = buckets[0];
          for (const bucket of buckets) if (bucket.n > best.n) best = bucket;
          if (!best.n) return '';
          const h = (v: number) => Math.round(v / best.n).toString(16).padStart(2, '0');
          return `#${h(best.r)}${h(best.g)}${h(best.b)}`;
        }, dataUrl)) || '';
    });
    return isHexColor(hex) ? hex.toLowerCase() : '';
  } catch {
    return '';
  }
}

/**
 * Looks at a link the user gave in the prompt (a YouTube channel, a site, a
 * brand page) and pulls real facts: title, description, a real brand image
 * and its main color. Returns null when the prompt has no link or the page
 * cannot be read.
 */
export async function researchPrompt(prompt: string): Promise<WebResearch | null> {
  const match = prompt.match(/https?:\/\/[^\s"'<>)]+/i);
  if (!match) return null;
  const url = match[0];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; LurkBot/1.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    // Big pages like YouTube put their meta tags deep in the file, so keep it whole.
    const html = (await res.text()).slice(0, 3_000_000);
    const title =
      metaContent(html, ['og:title', 'twitter:title']) ||
      decodeEntities(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || '');
    const description = metaContent(html, ['og:description', 'description', 'twitter:description']);
    let image = metaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
    // YouTube channel pages hide the big avatar in their JSON.
    if (!image) {
      const avatar = html.match(/"avatar":\{"thumbnails":\[\{"url":"(https:[^"]+)"/)?.[1];
      if (avatar) image = avatar.replace(/\\u0026/g, '&');
      else {
        const small = html.match(/"avatar":\{"avatarViewModel":\{"image":\{"sources":\[\{"url":"(https:[^"]+)"/)?.[1];
        if (small) image = small.replace(/\\u0026/g, '&');
      }
    }
    if (image.startsWith('//')) image = `https:${image}`;
    let color = metaContent(html, ['theme-color']);
    color = isHexColor(color) ? expandHex(color) : '';
    // Theme color on most pages is just the page background. The logo is the brand.
    if (image) {
      const fromLogo = await dominantColor(image);
      if (fromLogo) color = fromLogo;
    }
    return {
      url,
      title: title.slice(0, 140),
      description: description.slice(0, 400),
      image,
      color,
      accent: color ? shift(color, 60) : '',
    };
  } catch {
    return null;
  }
}

/** A plain-words research block the builder can use in its prompts. */
export function researchBrief(research: WebResearch): string {
  const lines = [
    `The user gave this link: ${research.url}`,
    'Lurk opened the page. Real facts from it, use them:',
  ];
  if (research.title) lines.push(`- Name: ${research.title}`);
  if (research.description) lines.push(`- About: ${research.description}`);
  if (research.image) {
    lines.push(
      `- Real brand image: ${research.image}`,
      `  Use this exact image URL in the page, for example as the logo in the nav and in the hero. Do not draw a fake logo and do not skip it.`
    );
  }
  if (research.color) {
    lines.push(
      `- Main brand color: ${research.color}`,
      `  Build the whole palette from this color: buttons, links, highlights and accents. Do not use purple, blue or any other default color.`
    );
  }
  return lines.join('\n');
}
