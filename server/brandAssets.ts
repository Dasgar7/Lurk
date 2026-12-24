import { browserService } from './browserService';
import type { ProjectFile } from './projects';

export async function rasterizeOgImage(svg: string): Promise<string | null> {
  try {
    let png: string | null = null;
    await browserService.withIsolatedPage(async (page) => {
      await page.setViewportSize({ width: 1200, height: 630 });
      await page.setContent(`<!DOCTYPE html><html><body style="margin:0">${svg}</body></html>`, { waitUntil: 'load' });
      const buffer = await page.screenshot({ type: 'png' });
      png = buffer.toString('base64');
    });
    return png;
  } catch {
    return null;
  }
}

export async function attachOgPng(files: ProjectFile[]): Promise<ProjectFile[]> {
  const svg = files.find((file) => file.path === 'og-image.svg')?.content;
  if (!svg) return files;
  if (files.some((file) => file.path === 'og-image.png' && file.content)) return files;
  const png = await rasterizeOgImage(svg);
  if (!png) return files;
  const next = files.filter((file) => file.path !== 'og-image.png');
  next.push({ path: 'og-image.png', language: 'plaintext', content: png, updatedAt: Date.now() });
  return next;
}
