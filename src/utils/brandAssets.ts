import type { ProjectFile, ProjectSpec } from '../types/lurk';

export const BRAND_FILE_PATHS = ['favicon.svg', 'icon.svg', 'og-image.svg'] as const;

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initials(name: string): string {
  const parts = String(name || 'App')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const letters = (parts[0]?.[0] || 'A') + (parts[1]?.[0] || parts[0]?.[1] || '');
  return letters.toUpperCase().slice(0, 2);
}

function subjectMark(archetype: string): string {
  const kind = String(archetype || '').toLowerCase();
  if (/(snake|2048|memory|ttt|breakout|game)/.test(kind)) {
    return '<rect x="18" y="22" width="28" height="20" rx="4" fill="none" stroke="#fff" stroke-width="3"/><circle cx="27" cy="32" r="2.4" fill="#fff"/><circle cx="37" cy="32" r="2.4" fill="#fff"/>';
  }
  if (/(landing|portfolio|website|store)/.test(kind)) {
    return '<path d="M16 40 L32 18 L48 40 Z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>';
  }
  return '<rect x="20" y="18" width="24" height="28" rx="4" fill="none" stroke="#fff" stroke-width="3"/><path d="M26 28h12M26 35h12" stroke="#fff" stroke-width="3" stroke-linecap="round"/>';
}

export function buildFaviconSvg(spec: Pick<ProjectSpec, 'name' | 'primary' | 'accent' | 'archetype'>): string {
  const primary = spec.primary || '#7c3aed';
  const accent = spec.accent || '#ec4899';
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${escapeXml(spec.name || 'App')} icon">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${escapeXml(primary)}"/>
      <stop offset="1" stop-color="${escapeXml(accent)}"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="16" fill="url(#g)"/>
  ${subjectMark(spec.archetype)}
  <text x="32" y="54" text-anchor="middle" font-family="Georgia, serif" font-size="11" fill="#fff">${escapeXml(initials(spec.name))}</text>
</svg>
`;
}

export function buildOgImageSvg(spec: Pick<ProjectSpec, 'name' | 'tagline' | 'primary' | 'accent' | 'archetype' | 'prompt'>): string {
  const primary = spec.primary || '#7c3aed';
  const accent = spec.accent || '#ec4899';
  const title = escapeXml((spec.name || 'Lurk project').slice(0, 42));
  const tagline = escapeXml((spec.tagline || spec.prompt || 'Built with Lurk').slice(0, 90));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${title} social preview">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b1020"/>
      <stop offset="1" stop-color="${escapeXml(primary)}"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="1040" cy="120" r="180" fill="${escapeXml(accent)}" opacity="0.28"/>
  <circle cx="160" cy="540" r="140" fill="${escapeXml(primary)}" opacity="0.35"/>
  <rect x="72" y="72" width="96" height="96" rx="24" fill="${escapeXml(accent)}"/>
  <text x="120" y="132" text-anchor="middle" font-family="Georgia, serif" font-size="36" fill="#fff">${escapeXml(initials(spec.name))}</text>
  <text x="72" y="280" font-family="Georgia, serif" font-size="72" fill="#ffffff">${title}</text>
  <text x="72" y="360" font-family="Georgia, serif" font-size="32" fill="#e5e7eb">${tagline}</text>
  <text x="72" y="540" font-family="Georgia, serif" font-size="24" fill="#cbd5e1">${escapeXml(spec.archetype || 'app')}</text>
</svg>
`;
}

export function ensureHtmlBrandTags(html: string, spec: Pick<ProjectSpec, 'name' | 'tagline' | 'prompt'>): string {
  let text = html || '';
  const title = escapeXml(spec.name || 'Lurk project');
  const description = escapeXml(spec.tagline || spec.prompt || spec.name || 'A site built with Lurk');
  const tags = [
    '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="icon.svg">',
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    '<meta property="og:image" content="og-image.svg">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:image" content="og-image.svg">',
  ];
  if (!/<head[\s>]/i.test(text)) {
    text = text.replace(/<html([^>]*)>/i, '<html$1>\n<head></head>');
  }
  for (const tag of tags) {
    const key = tag.includes('rel="icon"')
      ? /rel=["']icon["']/i
      : tag.includes('apple-touch-icon')
        ? /apple-touch-icon/i
        : tag.includes('og:title')
          ? /property=["']og:title["']/i
          : tag.includes('og:description')
            ? /property=["']og:description["']/i
            : tag.includes('og:image')
              ? /property=["']og:image["']/i
              : tag.includes('twitter:card')
                ? /name=["']twitter:card["']/i
                : /name=["']twitter:image["']/i;
    if (!key.test(text)) {
      text = text.replace(/<head([^>]*)>/i, `<head$1>\n  ${tag}`);
    }
  }
  return text;
}

export function brandFilesForSpec(spec: ProjectSpec, now = Date.now()): ProjectFile[] {
  const icon = buildFaviconSvg(spec);
  return [
    { path: 'favicon.svg', language: 'plaintext', content: icon, updatedAt: now },
    { path: 'icon.svg', language: 'plaintext', content: icon, updatedAt: now },
    { path: 'og-image.svg', language: 'plaintext', content: buildOgImageSvg(spec), updatedAt: now },
  ];
}

export function ensureProjectBrandAssets(
  files: ProjectFile[],
  spec: Pick<ProjectSpec, 'name' | 'tagline' | 'prompt' | 'primary' | 'accent' | 'archetype'>
): ProjectFile[] {
  const now = Date.now();
  const next = files.map((file) => ({ ...file }));
  const has = (filePath: string) => next.some((file) => file.path === filePath);
  const generated = brandFilesForSpec(spec as ProjectSpec, now);
  for (const file of generated) {
    if (!has(file.path) || !next.find((item) => item.path === file.path)?.content.trim()) {
      const index = next.findIndex((item) => item.path === file.path);
      if (index >= 0) next[index] = file;
      else next.push(file);
    }
  }
  const htmlIndex = next.findIndex((file) => file.path === 'index.html');
  if (htmlIndex >= 0) {
    next[htmlIndex] = { ...next[htmlIndex], content: ensureHtmlBrandTags(next[htmlIndex].content, spec), updatedAt: now };
  }
  return next;
}

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
