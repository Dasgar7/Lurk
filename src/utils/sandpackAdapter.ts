import { ProjectFile } from '../types/lurk';

export interface SandpackAdapterResult {
  files: Record<string, { code: string; active?: boolean }>;
  customSetup: {
    entry: string;
    dependencies: Record<string, string>;
  };
  options: {
    externalResources: string[];
    recompileMode: 'delayed';
    recompileDelay: number;
    activeFile?: string;
  };
}

const DEFAULT_REACT_DEPS: Record<string, string> = {
  react: '^19.0.0',
  'react-dom': '^19.0.0',
  'lucide-react': '^1.16.0',
};

/**
 * Normalizes any relative or leading-slash file path to Sandpack root slash format.
 * Example: "src/App.tsx" -> "/src/App.tsx"
 */
export function normalizeSandpackPath(rawPath: string): string {
  const trimmed = (rawPath || '')
    .trim()
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '');
  return '/' + trimmed;
}

/**
 * Strips script tags that import src/main.tsx from root index.html to create Sandpack's public/index.html.
 */
export function transformRootHtmlToPublicHtml(htmlContent: string): string {
  return htmlContent
    .replace(/<script\b[^>]*src=["']\/?src\/main\.(tsx|jsx|js|ts)["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*src=["']\/?src\/main\.(tsx|jsx|js|ts)["'][^>]*\/>/gi, '');
}

/**
 * Converts Lurk project files into the format required by Sandpack's client-side 'react-ts' bundler template.
 */
export function toSandpackFiles(files: ProjectFile[]): SandpackAdapterResult {
  const sandpackFiles: Record<string, { code: string; active?: boolean }> = {};

  let extractedDeps: Record<string, string> = { ...DEFAULT_REACT_DEPS };
  let rootHtmlFile: ProjectFile | undefined;
  let hasPublicIndexHtml = false;
  let hasMainFile = false;
  let hasAppFile = false;
  let hasPackageJson = false;

  for (const file of files) {
    const norm = normalizeSandpackPath(file.path);
    const content = file.content ?? '';

    if (norm === '/package.json') {
      hasPackageJson = true;
      try {
        const parsed = JSON.parse(content);
        if (parsed && typeof parsed === 'object') {
          if (parsed.dependencies && typeof parsed.dependencies === 'object') {
            extractedDeps = { ...extractedDeps, ...parsed.dependencies };
          }
          parsed.main = '/src/main.tsx';
          sandpackFiles['/package.json'] = { code: JSON.stringify(parsed, null, 2) };
          continue;
        }
      } catch {
        // invalid JSON; use fallback
      }
    }

    if (norm === '/index.html') {
      rootHtmlFile = file;
    } else if (norm === '/public/index.html') {
      hasPublicIndexHtml = true;
    }

    if (norm === '/src/main.tsx' || norm === '/src/main.jsx' || norm === '/src/index.tsx') {
      hasMainFile = true;
    }

    if (norm === '/src/App.tsx' || norm === '/src/App.jsx') {
      hasAppFile = true;
    }

    sandpackFiles[norm] = { code: content };
  }

  // 1. If public/index.html is missing, derive it from root index.html
  if (!hasPublicIndexHtml) {
    if (rootHtmlFile) {
      const publicHtml = transformRootHtmlToPublicHtml(rootHtmlFile.content);
      sandpackFiles['/public/index.html'] = { code: publicHtml };
    } else {
      sandpackFiles['/public/index.html'] = {
        code: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React App</title>
  </head>
  <body class="bg-zinc-950 text-white antialiased">
    <div id="root"></div>
  </body>
</html>`,
      };
    }
  }

  // 2. Ensure package.json exists in sandpack with main pointing to /src/main.tsx
  if (!hasPackageJson) {
    sandpackFiles['/package.json'] = {
      code: JSON.stringify(
        {
          name: 'react-project',
          main: '/src/main.tsx',
          dependencies: extractedDeps,
        },
        null,
        2
      ),
    };
  }

  // 3. Fallback entry files if missing
  if (!hasMainFile && hasAppFile) {
    sandpackFiles['/src/main.tsx'] = {
      code: `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);`,
    };
  }

  // Set default active file
  const activeFile = sandpackFiles['/src/App.tsx']
    ? '/src/App.tsx'
    : sandpackFiles['/src/main.tsx']
    ? '/src/main.tsx'
    : '/public/index.html';

  if (sandpackFiles[activeFile]) {
    sandpackFiles[activeFile].active = true;
  }

  return {
    files: sandpackFiles,
    customSetup: {
      entry: '/src/main.tsx',
      dependencies: extractedDeps,
    },
    options: {
      externalResources: ['https://cdn.tailwindcss.com'],
      recompileMode: 'delayed',
      recompileDelay: 600,
      activeFile,
    },
  };
}

/**
 * Maps a file update from Sandpack back to the Lurk ProjectFile list.
 * Handles /public/index.html -> index.html synchronization if index.html is the source.
 */
export function updateProjectFilesFromSandpack(
  projectFiles: ProjectFile[],
  sandpackPath: string,
  newCode: string
): ProjectFile[] {
  const normTarget = normalizeSandpackPath(sandpackPath);
  const now = Date.now();

  let matched = false;
  const updated = projectFiles.map((f) => {
    const fNorm = normalizeSandpackPath(f.path);
    if (fNorm === normTarget) {
      matched = true;
      return { ...f, content: newCode, updatedAt: now };
    }
    // If user edited /public/index.html, but project only has index.html
    if (
      normTarget === '/public/index.html' &&
      fNorm === '/index.html' &&
      !projectFiles.some((x) => normalizeSandpackPath(x.path) === '/public/index.html')
    ) {
      matched = true;
      return { ...f, content: newCode, updatedAt: now };
    }
    return f;
  });

  if (!matched) {
    // Add as new project file
    const cleanPath = sandpackPath.replace(/^\/+/, '');
    const ext = cleanPath.split('.').pop()?.toLowerCase();
    const language =
      ext === 'html' ? 'html' :
      ext === 'css' ? 'css' :
      ext === 'js' || ext === 'jsx' ? 'javascript' :
      ext === 'ts' || ext === 'tsx' ? 'typescript' :
      ext === 'json' ? 'json' :
      ext === 'md' ? 'markdown' : 'javascript';

    updated.push({
      path: cleanPath,
      language,
      content: newCode,
      updatedAt: now,
    });
  }

  return updated;
}
