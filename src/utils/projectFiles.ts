import type { FileLanguage, ProjectFile } from '../types/lurk';

const MAX_FILES = 80;
const PROTECTED_DELETE = new Set(['index.html']);

export function languageForPath(filePath: string): FileLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'plaintext';
}

export function sanitizeProjectFilePath(raw: string): string | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .slice(0, 160);
  if (!cleaned || cleaned.includes('\0') || cleaned.split('/').some((part) => part === '..' || part === '.')) return null;
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleaned)) return null;
  if (cleaned.endsWith('/')) return null;
  return cleaned;
}

export function canDeleteProjectFile(filePath: string): boolean {
  return !PROTECTED_DELETE.has(filePath.replace(/^\.?\//, '').toLowerCase());
}

export function defaultFileContent(filePath: string): string {
  const language = languageForPath(filePath);
  if (language === 'html') return '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>New page</title>\n</head>\n<body>\n  <h1>New page</h1>\n</body>\n</html>\n';
  if (language === 'css') return '/* New stylesheet */\n';
  if (language === 'javascript') return '// New script\n';
  if (language === 'json') return '{}\n';
  if (language === 'markdown') return `# ${filePath}\n`;
  return '';
}

export function createProjectFile(files: ProjectFile[], rawPath: string, now = Date.now()): { files: ProjectFile[]; error?: string; path?: string } {
  const path = sanitizeProjectFilePath(rawPath);
  if (!path) return { files, error: 'Use a simple file name such as about.html or notes.js.' };
  if (files.some((file) => file.path === path)) return { files, error: 'That file already exists.' };
  if (files.length >= MAX_FILES) return { files, error: 'This project already has the maximum number of files.' };
  return {
    files: [...files, { path, language: languageForPath(path), content: defaultFileContent(path), updatedAt: now }],
    path,
  };
}

export function renameProjectFile(files: ProjectFile[], fromPath: string, rawNext: string, now = Date.now()): { files: ProjectFile[]; error?: string; path?: string } {
  const next = sanitizeProjectFilePath(rawNext);
  if (!next) return { files, error: 'Use a simple file name such as about.html or notes.js.' };
  if (!files.some((file) => file.path === fromPath)) return { files, error: 'That file was not found.' };
  if (fromPath === 'index.html' && next !== 'index.html') return { files, error: 'index.html is the entry file and cannot be renamed.' };
  if (files.some((file) => file.path === next && file.path !== fromPath)) return { files, error: 'That file already exists.' };
  return {
    files: files.map((file) => (file.path === fromPath ? { ...file, path: next, language: languageForPath(next), updatedAt: now } : file)),
    path: next,
  };
}

export function deleteProjectFile(files: ProjectFile[], filePath: string): { files: ProjectFile[]; error?: string } {
  if (!canDeleteProjectFile(filePath)) return { files, error: 'index.html is required and cannot be deleted.' };
  if (!files.some((file) => file.path === filePath)) return { files, error: 'That file was not found.' };
  if (files.length <= 1) return { files, error: 'A project needs at least one file.' };
  return { files: files.filter((file) => file.path !== filePath) };
}
