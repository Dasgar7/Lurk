import type { Project, ProjectFile } from '../types/lurk';
import { ensureProjectBrandAssets, svgToDataUri } from './brandAssets';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZip(files: ProjectFile[]): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.path.replace(/^\/+/, ''));
    const data = file.path.toLowerCase().endsWith('.png') && /^[A-Za-z0-9+/=\s]+$/.test(file.content || '') && !(file.content || '').includes('<')
      ? Uint8Array.from(atob((file.content || '').replace(/\s/g, '')), (ch) => ch.charCodeAt(0))
      : enc.encode(file.content || '');
    const crc = crc32(data);
    const localHeader = new Uint8Array(30 + name.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    localHeader.set(name, 30);
    const centralHeader = new Uint8Array(46 + name.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(name, 46);
    local.push(localHeader, data);
    central.push(centralHeader);
    offset += localHeader.length + data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const part of [...local, ...central, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function exportReadme(project: Pick<Project, 'name' | 'summary' | 'files'>): string {
  const fileList = project.files.map((file) => `- \`${file.path}\``).join('\n') || '- `index.html`';
  return `# ${project.name || 'Lurk project'}

${project.summary || 'A complete static project built with Lurk.'}

This export is a static HTML/CSS/JS site. There is no build step.

## Files

${fileList}

## Run locally

1. Unzip the download.
2. Open \`index.html\` in a browser, or serve the folder:

\`\`\`bash
npx --yes serve .
\`\`\`

## Deploy in one step

- **Netlify:** drag the unzipped folder onto [Netlify Drop](https://app.netlify.com/drop).
- **Vercel:** import the folder as a static project. Leave the build command empty and set the output directory to \`.\`.

Lurk preview can use the hosted app backend. After export, generated apps keep working with the localStorage fallback in \`store.js\` / \`api.js\`.
`;
}

function exportPathKey(filePath: string): string {
  return filePath.replace(/^\.?\//, '').toLowerCase();
}

export const EXPORT_VERCEL_JSON = `{
  "cleanUrls": true,
  "trailingSlash": false
}
`;

export const EXPORT_NETLIFY_TOML = `[build]
  publish = "."
`;

export function filesForExport(project: Pick<Project, 'name' | 'summary' | 'files'> & { spec?: Project['spec'] }): ProjectFile[] {
  const files = ensureProjectBrandAssets(project.files.map((file) => ({ ...file })), {
    name: project.name,
    tagline: project.summary,
    prompt: project.summary,
    primary: project.spec?.primary || '#7c3aed',
    accent: project.spec?.accent || '#ec4899',
    archetype: project.spec?.archetype || 'website',
  });
  const has = (name: string) => files.some((file) => exportPathKey(file.path) === name);
  const now = Date.now();
  if (!has('readme.md')) {
    files.push({
      path: 'README.md',
      language: 'markdown',
      content: exportReadme(project),
      updatedAt: now,
    });
  }
  if (!has('vercel.json')) {
    files.push({
      path: 'vercel.json',
      language: 'json',
      content: EXPORT_VERCEL_JSON,
      updatedAt: now,
    });
  }
  if (!has('netlify.toml')) {
    files.push({
      path: 'netlify.toml',
      language: 'plaintext',
      content: EXPORT_NETLIFY_TOML,
      updatedAt: now,
    });
  }
  return files;
}

function fileByRef(files: ProjectFile[], ref: string): ProjectFile | undefined {
  const clean = ref.replace(/\\/g, '/').replace(/^\.?\//, '').split('?')[0].split('#')[0];
  return files.find((file) => file.path.replace(/^\.?\//, '') === clean);
}

function isExternalRef(ref: string): boolean {
  const value = ref.trim();
  return /^(https?:)?\/\//i.test(value) || /^data:/i.test(value) || value.startsWith('#') || value.startsWith('/api/');
}

export function exportSingleFileHtml(project: Pick<Project, 'name' | 'files'>): string {
  const htmlFile = project.files.find((file) => file.path.replace(/^\.?\//, '').toLowerCase() === 'index.html');
  let html = htmlFile?.content || '<!DOCTYPE html><html><head><title>Lurk project</title></head><body></body></html>';
  html = html.replace(/<link\b([^>]*?)href\s*=\s*["']([^"']+)["']([^>]*)>/gi, (full, before: string, href: string, after: string) => {
    if (isExternalRef(href)) return full;
    const file = fileByRef(project.files, href);
    if (!file) return full;
    if (/\.css$/i.test(file.path)) return `<style data-lurk-inline="${file.path}">\n${file.content}\n</style>`;
    if (/\.svg$/i.test(file.path)) return full.replace(href, svgToDataUri(file.content));
    return full;
  });
  html = html.replace(/(<meta\b[^>]*(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["'])([^"']+)(["'][^>]*>)/gi, (full, start: string, href: string, end: string) => {
    const file = fileByRef(project.files, href);
    if (!file || !/\.svg$/i.test(file.path)) return full;
    return `${start}${svgToDataUri(file.content)}${end}`;
  });
  html = html.replace(/<script\b([^>]*?)src\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (full, before: string, src: string, after: string) => {
    if (isExternalRef(src)) return full;
    const file = fileByRef(project.files, src);
    if (!file) return full;
    const safe = file.content.replace(/<\/script/gi, '<\\/script');
    return `<script data-lurk-inline="${file.path}">\n${safe}\n</script>`;
  });
  if (!/<title[\s>]/i.test(html) && project.name) {
    html = html.replace(/<head([^>]*)>/i, `<head$1>\n  <title>${project.name}</title>`);
  }
  return html;
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadSingleFileHtml(project: Project): void {
  if (!project.files.length) return;
  const html = exportSingleFileHtml(project);
  const slug = (project.name || 'lurk-project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lurk-project';
  downloadTextFile(`${slug}.html`, html, 'text/html;charset=utf-8');
}

export function downloadProjectZip(project: Project): void {
  if (!project.files.length) return;
  const bytes = buildZip(filesForExport(project));
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(project.name || 'lurk-project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lurk-project'}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
