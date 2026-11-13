import { Project, ProjectFile } from '../types/lurk';

export function normalizeAssetPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '')
    .split('?')[0]
    .split('#')[0];
}

function isExternalUrl(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  return (
    /^(https?:)?\/\//i.test(trimmed) ||
    /^data:/i.test(trimmed) ||
    /^blob:/i.test(trimmed)
  );
}

export function inferAssetMimeType(
  filePath: string,
  explicitMime?: string
): string {
  if (explicitMime && explicitMime.trim()) {
    return explicitMime.trim();
  }
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return 'application/octet-stream';
}

export function getProjectFileDataUrl(file: ProjectFile): string {
  const raw = (file.content || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:')) return raw;
  const mime = inferAssetMimeType(file.path, file.mimeType);
  return `data:${mime};base64,${raw}`;
}

export function buildPreviewSrcDoc(
  files: ProjectFile[],
  projectId: string
): string {
  const htmlFile =
    files.find((f) => normalizeAssetPath(f.path) === 'index.html') ||
    files.find((f) => f.language === 'html');

  if (!htmlFile) {
    return `<!DOCTYPE html><html><body style="background:#09090b;color:#a1a1aa;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">Building… see Chat</body></html>`;
  }

  const fileMap = new Map<string, ProjectFile>();
  const assetDataUrlMap: Record<string, string> = {};

  files.forEach((f) => {
    const norm = normalizeAssetPath(f.path);
    fileMap.set(norm, f);
    if (
      (f.encoding === 'base64' ||
        f.language === 'asset' ||
        norm.startsWith('assets/')) &&
      f.content
    ) {
      const dataUrl = getProjectFileDataUrl(f);
      if (dataUrl) {
        assetDataUrlMap[norm] = dataUrl;
        assetDataUrlMap[norm.toLowerCase()] = dataUrl;
      }
    }
  });

  const resolveAssetRef = (rawRef: string): string | null => {
    if (!rawRef || isExternalUrl(rawRef)) return null;
    const norm = normalizeAssetPath(rawRef);
    return assetDataUrlMap[norm] || assetDataUrlMap[norm.toLowerCase()] || null;
  };

  const replaceCssUrls = (cssText: string): string => {
    return cssText.replace(
      /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
      (fullMatch, _quote: string, urlPath: string) => {
        const resolved = resolveAssetRef(urlPath);
        return resolved ? `url("${resolved}")` : fullMatch;
      }
    );
  };

  const inlinedCssPaths = new Set<string>();
  const inlinedJsPaths = new Set<string>();

  let doc = htmlFile.content;

  // 1. Inline <link rel="stylesheet" href="X"> matching project files in place
  doc = doc.replace(/<link\b[^>]*>/gi, (fullTag) => {
    if (!/rel=["']stylesheet["']/i.test(fullTag)) return fullTag;
    const hrefMatch = fullTag.match(/href=["']([^"']+)["']/i);
    if (!hrefMatch) return fullTag;
    const rawHref = hrefMatch[1];
    if (isExternalUrl(rawHref)) return fullTag;
    const norm = normalizeAssetPath(rawHref);
    const target = fileMap.get(norm);
    if (!target || target.encoding === 'base64') return fullTag;
    inlinedCssPaths.add(norm);
    return `<style data-file="${norm}">\n${replaceCssUrls(target.content)}\n</style>`;
  });

  // 2. Inline <script src="X"></script> matching project files in place (preserving order)
  doc = doc.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (fullTag, attrs: string) => {
      const srcMatch = attrs.match(/src=["']([^"']+)["']/i);
      if (!srcMatch) return fullTag;
      const rawSrc = srcMatch[1];
      if (isExternalUrl(rawSrc)) return fullTag;
      const norm = normalizeAssetPath(rawSrc);
      const target = fileMap.get(norm);
      if (!target || target.encoding === 'base64') return fullTag;
      inlinedJsPaths.add(norm);
      return `<script data-file="${norm}">\n${target.content}\n</script>`;
    }
  );

  // 3. Resolve static src="", href="", poster="", and inline CSS url() references to data: URLs
  doc = doc.replace(
    /(\b(?:src|href|poster)\s*=\s*)(["'])([^"']+)\2/gi,
    (fullMatch, prefix: string, quote: string, rawVal: string) => {
      const resolved = resolveAssetRef(rawVal);
      return resolved ? `${prefix}${quote}${resolved}${quote}` : fullMatch;
    }
  );
  doc = replaceCssUrls(doc);

  // 4. Append any unreferenced project CSS files into <head>
  const extraCss = files
    .filter(
      (f) =>
        f.encoding !== 'base64' &&
        (f.language === 'css' || f.path.endsWith('.css')) &&
        !inlinedCssPaths.has(normalizeAssetPath(f.path))
    )
    .map(
      (f) =>
        `<style data-file="${normalizeAssetPath(f.path)}">\n${replaceCssUrls(
          f.content
        )}\n</style>`
    )
    .join('\n');

  if (extraCss) {
    if (/<\/head>/i.test(doc)) {
      doc = doc.replace(/<\/head>/i, `${extraCss}\n</head>`);
    } else {
      doc = `${extraCss}\n${doc}`;
    }
  }

  // 5. Inject runtime asset resolver + runtime error bridge into <head>
  const runtimeBridgeScript = `<script>
    (function() {
      var assetMap = ${JSON.stringify(assetDataUrlMap)};
      function resolveAsset(raw) {
        if (typeof raw !== 'string' || !raw) return raw;
        var t = raw.trim();
        if (/^(https?:)?\\/\\//i.test(t) || /^data:/i.test(t) || /^blob:/i.test(t)) return raw;
        var norm = t.replace(/^(\\.\\/)+/, '').replace(/^\\/+/, '').split('?')[0].split('#')[0];
        return assetMap[norm] || assetMap[norm.toLowerCase()] || raw;
      }
      window.__LURK_ASSETS__ = assetMap;
      window.__lurkResolveAsset = resolveAsset;

      if (typeof window.fetch === 'function') {
        var origFetch = window.fetch.bind(window);
        window.fetch = function(input, init) {
          if (typeof input === 'string') {
            input = resolveAsset(input);
          } else if (input && typeof Request !== 'undefined' && input instanceof Request) {
            try {
              var u = new URL(input.url);
              var rel = u.pathname.replace(/^\\/+/, '');
              var mapped = assetMap[rel] || assetMap[rel.toLowerCase()];
              if (mapped) return origFetch(mapped, init);
            } catch (e) {}
          }
          return origFetch(input, init);
        };
      }

      function patchProp(proto, prop) {
        if (!proto) return;
        var desc = Object.getOwnPropertyDescriptor(proto, prop);
        if (!desc || !desc.set || !desc.get) return;
        try {
          Object.defineProperty(proto, prop, {
            configurable: true,
            enumerable: desc.enumerable,
            get: function() { return desc.get.call(this); },
            set: function(val) { desc.set.call(this, resolveAsset(val)); }
          });
        } catch (e) {}
      }

      if (typeof HTMLImageElement !== 'undefined') patchProp(HTMLImageElement.prototype, 'src');
      if (typeof HTMLMediaElement !== 'undefined') patchProp(HTMLMediaElement.prototype, 'src');
      if (typeof HTMLVideoElement !== 'undefined') patchProp(HTMLVideoElement.prototype, 'poster');
      if (typeof HTMLSourceElement !== 'undefined') patchProp(HTMLSourceElement.prototype, 'src');

      var resolveCssUrlString = function(val) {
        if (typeof val !== 'string' || val.indexOf('url(') === -1) return val;
        return val.replace(/url\(\s*(['"]?)([^'")]+)\s*(['"]?)\s*\)/gi, function(m, _q1, u) {
          var r = resolveAsset(u);
          return r !== u ? 'url("' + r + '")' : m;
        });
      };

      if (typeof Element !== 'undefined' && Element.prototype.setAttribute) {
        var origSetAttr = Element.prototype.setAttribute;
        Element.prototype.setAttribute = function(name, value) {
          if (typeof name === 'string') {
            var lower = name.toLowerCase();
            if (lower === 'src' || lower === 'href' || lower === 'poster') {
              value = resolveAsset(value);
            } else if (lower === 'style' && typeof value === 'string') {
              value = resolveCssUrlString(value);
            }
          }
          return origSetAttr.call(this, name, value);
        };
      }

      if (typeof CSSStyleDeclaration !== 'undefined') {
        if (CSSStyleDeclaration.prototype.setProperty) {
          var origSetProp = CSSStyleDeclaration.prototype.setProperty;
          CSSStyleDeclaration.prototype.setProperty = function(prop, value, priority) {
            if (typeof value === 'string') {
              value = resolveCssUrlString(value);
            }
            return origSetProp.call(this, prop, value, priority);
          };
        }
        ['backgroundImage', 'background', 'cssText'].forEach(function(propName) {
          var desc = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, propName);
          if (desc && desc.set && desc.configurable) {
            Object.defineProperty(CSSStyleDeclaration.prototype, propName, {
              get: desc.get,
              set: function(val) {
                return desc.set.call(this, resolveCssUrlString(val));
              },
              configurable: true,
              enumerable: desc.enumerable
            });
          }
        });
      }

      if (typeof window.Audio === 'function') {
        var OrigAudio = window.Audio;
        var PatchedAudio = function(src) {
          return new OrigAudio(src !== undefined ? resolveAsset(src) : undefined);
        };
        PatchedAudio.prototype = OrigAudio.prototype;
        window.Audio = PatchedAudio;
      }

      if (typeof window.Image === 'function') {
        var OrigImage = window.Image;
        var PatchedImage = function(w, h) {
          return new OrigImage(w, h);
        };
        PatchedImage.prototype = OrigImage.prototype;
        window.Image = PatchedImage;
      }
    })();

    window.addEventListener('error', function(e) {
      window.parent.postMessage({
        type: 'LURK_RUNTIME_ERROR',
        projectId: ${JSON.stringify(projectId)},
        message: e.message || 'Runtime execution error',
        file: 'app.js',
        line: e.lineno || 1
      }, '*');
    });
    window.addEventListener('unhandledrejection', function(e) {
      window.parent.postMessage({
        type: 'LURK_RUNTIME_ERROR',
        projectId: ${JSON.stringify(projectId)},
        message: String(e.reason || 'Unhandled promise rejection'),
        file: 'app.js'
      }, '*');
    });

    window.addEventListener('message', function(ev) {
      if (!ev.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'LURK_BROWSER_ACTION') {
        var action = ev.data.action;
        var target = ev.data.target;
        var value = ev.data.value;
        var id = ev.data.id || String(Date.now());
        var res = {
          type: 'LURK_BROWSER_RESULT',
          id: id,
          projectId: ${JSON.stringify(projectId)},
          action: action,
          target: target,
          success: false,
          summary: '',
          elements: {}
        };

        try {
          if (action === 'inspect') {
            var buttons = document.querySelectorAll('button, [role="button"]');
            var inputs = document.querySelectorAll('input, textarea');
            var canvases = document.querySelectorAll('canvas');
            var links = document.querySelectorAll('a');
            res.success = true;
            res.elements = {
              buttons: buttons.length,
              inputs: inputs.length,
              canvas: canvases.length,
              links: links.length
            };
            res.summary = 'Inspected DOM: ' + buttons.length + ' buttons, ' + inputs.length + ' inputs, ' + canvases.length + ' canvas.';
          } else if (action === 'click') {
            var el = null;
            if (target) {
              try { el = document.querySelector(target); } catch(e) {}
              if (!el) {
                var candidates = document.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]');
                for (var ci = 0; ci < candidates.length; ci++) {
                  if (candidates[ci].textContent && candidates[ci].textContent.trim().toLowerCase().indexOf(target.toLowerCase()) !== -1) {
                    el = candidates[ci];
                    break;
                  }
                }
              }
            } else {
              el = document.querySelector('button, [role="button"], a');
            }

            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.click();
              res.success = true;
              res.summary = 'Clicked ' + (el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
            } else {
              res.summary = 'Element not found: ' + (target || 'button');
            }
          } else if (action === 'type') {
            var inputEl = target ? document.querySelector(target) : document.querySelector('input, textarea');
            if (inputEl) {
              inputEl.focus();
              inputEl.value = value || '';
              inputEl.dispatchEvent(new Event('input', { bubbles: true }));
              inputEl.dispatchEvent(new Event('change', { bubbles: true }));
              res.success = true;
              res.summary = 'Typed value into ' + (inputEl.tagName.toLowerCase() + (inputEl.id ? '#' + inputEl.id : ''));
            } else {
              res.summary = 'Target input not found: ' + (target || 'input');
            }
          } else if (action === 'scroll') {
            window.scrollBy({ top: typeof value === 'number' ? value : 200, behavior: 'smooth' });
            res.success = true;
            res.summary = 'Scrolled window by ' + (typeof value === 'number' ? value : 200) + 'px';
          }
        } catch (actErr) {
          res.summary = 'Error during browser action: ' + (actErr.message || String(actErr));
        }

        if (window.parent) {
          window.parent.postMessage(res, '*');
        }
      }
    });
  </script>`;

  if (/<head\b[^>]*>/i.test(doc)) {
    doc = doc.replace(/<head\b[^>]*>/i, (m) => `${m}\n${runtimeBridgeScript}`);
  } else {
    doc = `${runtimeBridgeScript}\n${doc}`;
  }

  // 6. Append any unreferenced project JS files before </body>
  const extraJs = files
    .filter(
      (f) =>
        f.encoding !== 'base64' &&
        (f.language === 'javascript' ||
          f.language === 'typescript' ||
          f.path.endsWith('.js')) &&
        !inlinedJsPaths.has(normalizeAssetPath(f.path))
    )
    .map(
      (f) =>
        `<script data-file="${normalizeAssetPath(f.path)}">\n${f.content}\n</script>`
    )
    .join('\n');

  if (extraJs) {
    if (/<\/body>/i.test(doc)) {
      doc = doc.replace(/<\/body>/i, `${extraJs}\n</body>`);
    } else {
      doc = `${doc}\n${extraJs}`;
    }
  }

  return doc;
}

// ============================================================================
// REAL BINARY ZIP ARCHIVE GENERATOR (Zero-dependency, supports binary assets)
// ============================================================================
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function base64ToUint8Array(raw: string): Uint8Array {
  const cleaned = raw
    .trim()
    .replace(/^data:[^,]+,/, '')
    .replace(/\s+/g, '');
  if (!cleaned) return new Uint8Array(0);
  const binStr = atob(cleaned);
  const out = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    out[i] = binStr.charCodeAt(i);
  }
  return out;
}

export function buildProjectZipBytes(files: ProjectFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const filePath = normalizeAssetPath(file.path);
    if (!filePath) continue;
    const nameBytes = encoder.encode(filePath);
    const dataBytes =
      file.encoding === 'base64' || file.language === 'asset'
        ? base64ToUint8Array(file.content || '')
        : encoder.encode(file.content || '');
    const checksum = crc32(dataBytes);
    const size = dataBytes.byteLength;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // General purpose bit flag (UTF-8)
    lv.setUint16(8, 0, true); // Compression method (0 = Store)
    lv.setUint16(10, 0, true); // Last mod file time
    lv.setUint16(12, 0x5421, true); // Last mod file date
    lv.setUint32(14, checksum, true); // CRC-32
    lv.setUint32(18, size, true); // Compressed size
    lv.setUint32(22, size, true); // Uncompressed size
    lv.setUint16(26, nameBytes.byteLength, true); // File name length
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central file header signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed to extract
    cv.setUint16(8, 0x0800, true); // General purpose bit flag (UTF-8)
    cv.setUint16(10, 0, true); // Compression method (0 = Store)
    cv.setUint16(12, 0, true); // Last mod file time
    cv.setUint16(14, 0x5421, true); // Last mod file date
    cv.setUint32(16, checksum, true); // CRC-32
    cv.setUint32(20, size, true); // Compressed size
    cv.setUint32(24, size, true); // Uncompressed size
    cv.setUint16(28, nameBytes.byteLength, true); // File name length
    cv.setUint16(30, 0, true); // Extra field length
    cv.setUint16(32, 0, true); // File comment length
    cv.setUint16(34, 0, true); // Disk number start
    cv.setUint16(36, 0, true); // Internal file attributes
    cv.setUint32(38, 0, true); // External file attributes
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + dataBytes.byteLength;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central dir signature
  ev.setUint16(4, 0, true); // Number of this disk
  ev.setUint16(6, 0, true); // Disk where central directory starts
  ev.setUint16(8, centralParts.length, true); // Total entries on this disk
  ev.setUint16(10, centralParts.length, true); // Total entries in central dir
  ev.setUint32(12, centralSize, true); // Size of central directory
  ev.setUint32(16, offset, true); // Offset of start of central directory
  ev.setUint16(20, 0, true); // Comment length

  const totalSize = offset + centralSize + eocd.byteLength;
  const archive = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    archive.set(part, pos);
    pos += part.byteLength;
  }
  for (const part of centralParts) {
    archive.set(part, pos);
    pos += part.byteLength;
  }
  archive.set(eocd, pos);
  return archive;
}

export function prepareProjectExportFiles(project: Project): ProjectFile[] {
  if (project.kind !== 'react') {
    return project.files;
  }

  const exportFiles: ProjectFile[] = project.files.map((f) => ({ ...f }));
  const now = Date.now();

  // 1. Scaffolding: package.json
  const pkgIdx = exportFiles.findIndex(
    (f) => normalizeAssetPath(f.path).toLowerCase() === 'package.json'
  );
  let pkgData: any = {
    name: project.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'react-app',
    private: true,
    version: '0.0.0',
    type: 'module',
    scripts: {
      dev: 'vite',
      build: 'tsc -b && vite build',
      preview: 'vite preview',
    },
    dependencies: {
      react: '^19.0.0',
      'react-dom': '^19.0.0',
      'lucide-react': '^1.16.0',
    },
    devDependencies: {
      '@types/react': '^19.0.0',
      '@types/react-dom': '^19.0.0',
      '@vitejs/plugin-react': '^4.3.4',
      autoprefixer: '^10.4.20',
      postcss: '^8.4.49',
      tailwindcss: '^3.4.17',
      typescript: '^5.7.2',
      vite: '^6.0.7',
    },
  };

  if (pkgIdx !== -1) {
    try {
      const parsed = JSON.parse(exportFiles[pkgIdx].content);
      pkgData = {
        ...pkgData,
        ...parsed,
        scripts: {
          ...pkgData.scripts,
          ...(parsed.scripts || {}),
          dev: 'vite',
          build: 'tsc -b && vite build',
          preview: 'vite preview',
        },
        dependencies: {
          ...pkgData.dependencies,
          ...(parsed.dependencies || {}),
        },
        devDependencies: {
          ...pkgData.devDependencies,
          ...(parsed.devDependencies || {}),
        },
      };
    } catch {}
    exportFiles[pkgIdx].content = JSON.stringify(pkgData, null, 2);
  } else {
    exportFiles.unshift({
      path: 'package.json',
      language: 'json',
      content: JSON.stringify(pkgData, null, 2),
      updatedAt: now,
    });
  }

  // 2. Scaffolding: vite.config.ts
  if (!exportFiles.some((f) => normalizeAssetPath(f.path) === 'vite.config.ts')) {
    exportFiles.push({
      path: 'vite.config.ts',
      language: 'typescript',
      content: `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
});
`,
      updatedAt: now,
    });
  }

  // 3. Scaffolding: tsconfig.json
  if (!exportFiles.some((f) => normalizeAssetPath(f.path) === 'tsconfig.json')) {
    exportFiles.push({
      path: 'tsconfig.json',
      language: 'json',
      content: JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2020',
            useDefineForClassFields: true,
            lib: ['ES2020', 'DOM', 'DOM.Iterable'],
            module: 'ESNext',
            skipLibCheck: true,
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            resolveJsonModule: true,
            isolatedModules: true,
            noEmit: true,
            jsx: 'react-jsx',
            strict: true,
            noUnusedLocals: true,
            noUnusedParameters: true,
            noFallthroughCasesInSwitch: true,
          },
          include: ['src'],
        },
        null,
        2
      ),
      updatedAt: now,
    });
  }

  // 4. Scaffolding: tailwind.config.js
  if (!exportFiles.some((f) => normalizeAssetPath(f.path) === 'tailwind.config.js')) {
    exportFiles.push({
      path: 'tailwind.config.js',
      language: 'javascript',
      content: `/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
`,
      updatedAt: now,
    });
  }

  // 5. Scaffolding: postcss.config.js
  if (!exportFiles.some((f) => normalizeAssetPath(f.path) === 'postcss.config.js')) {
    exportFiles.push({
      path: 'postcss.config.js',
      language: 'javascript',
      content: `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`,
      updatedAt: now,
    });
  }

  // 6. Ensure src/index.css gets the three @tailwind directives if missing
  const cssIdx = exportFiles.findIndex((f) => {
    const p = normalizeAssetPath(f.path).toLowerCase();
    return p === 'src/index.css' || p === 'index.css';
  });

  const tailwindDirectives = `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n`;
  if (cssIdx !== -1) {
    let css = exportFiles[cssIdx].content || '';
    if (!css.includes('@tailwind base') || !css.includes('@tailwind utilities')) {
      exportFiles[cssIdx].content = tailwindDirectives + css;
    }
  } else {
    exportFiles.push({
      path: 'src/index.css',
      language: 'css',
      content: `${tailwindDirectives}html, body, #root {\n  height: 100%;\n  margin: 0;\n}\n`,
      updatedAt: now,
    });
  }

  // 7. Scaffolding: .gitignore
  if (!exportFiles.some((f) => normalizeAssetPath(f.path) === '.gitignore')) {
    exportFiles.push({
      path: '.gitignore',
      language: 'plaintext',
      content: `node_modules\ndist\ndist-ssr\n*.local\n.vscode/*\n!.vscode/extensions.json\n.idea\n.DS_Store\n*.suo\n*.ntvs*\n*.njsproj\n*.sln\n*.sw?\n`,
      updatedAt: now,
    });
  }

  // 8. Scaffolding: README.md with "npm install && npm run dev"
  const readmeIdx = exportFiles.findIndex(
    (f) => normalizeAssetPath(f.path).toLowerCase() === 'readme.md'
  );
  const startInstructions = `\n## Development\n\n\`\`\`bash\nnpm install && npm run dev\n\`\`\`\n`;
  if (readmeIdx !== -1) {
    if (!exportFiles[readmeIdx].content.includes('npm install && npm run dev')) {
      exportFiles[readmeIdx].content += startInstructions;
    }
  } else {
    exportFiles.push({
      path: 'README.md',
      language: 'markdown',
      content: `# ${project.name}\n\n${project.summary || 'React application built with Lurk.'}\n${startInstructions}`,
      updatedAt: now,
    });
  }

  return exportFiles;
}

export function downloadProjectBundle(project: Project): void {
  const exportFiles = prepareProjectExportFiles(project);
  const zipBytes = buildProjectZipBytes(exportFiles);
  const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  a.href = url;
  a.download = `${slug || 'lurk-project'}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
