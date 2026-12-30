import type { Express, NextFunction, Request, Response } from 'express';
import path from 'node:path';
import cors from 'cors';
import { config } from './config';
import { loadProject, verifyPreviewToken } from './projects';
import { injectPreviewRuntime } from './previewRuntime';

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

export const corsDelegate: cors.CorsOptionsDelegate<Request> = (req, callback) => {
  const origin = req.headers.origin;
  if (!origin) return callback(null, { origin: false });
  // Opaque sandboxed previews send Origin: null. Leave CORS headers to the /api/app middleware.
  if (origin === 'null') return callback(null, { origin: false });
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim().toLowerCase();
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host.toLowerCase() === host) return callback(null, { origin: true, credentials: true });
    if (!config.isProd && (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1')) {
      return callback(null, { origin: true, credentials: true });
    }
  } catch {
    return callback(null, { origin: false });
  }
  if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
    return callback(null, { origin: true, credentials: true });
  }
  return callback(null, { origin: false });
};

/** Allow LurkApp calls from sandboxed opaque-origin previews (`Origin: null`). */
export function applyOpaquePreviewCors(req: Request, res: Response, next: NextFunction): void {
  if (req.headers.origin === 'null') {
    res.setHeader('Access-Control-Allow-Origin', 'null');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
}

export function applyApiCors(app: Express): void {
  // Sandboxed previews run as an opaque origin (`null`) and still need LurkApp APIs.
  app.use('/api/app', applyOpaquePreviewCors);
  app.use('/api', cors(corsDelegate));
}

function previewPathname(req: Request): string {
  return String(req.originalUrl || req.url || '').split('?')[0];
}

function previewSearch(req: Request): string {
  const original = String(req.originalUrl || req.url || '');
  const index = original.indexOf('?');
  return index >= 0 ? original.slice(index) : '';
}

export function servePreview(req: Request, res: Response): void {
  const token = decodeURIComponent(String(req.params.token || ''));
  const verified = verifyPreviewToken(token);
  if (!verified) {
    res.status(403).type('text/plain').send('This preview link is invalid or expired.');
    return;
  }
  const project = loadProject(verified.uid, verified.projectId);
  if (!project) {
    res.status(404).type('text/plain').send('Project not found.');
    return;
  }
  const rawFile = (req.params as any)[0] || req.params.file || 'index.html';
  const clean = path.posix.normalize(String(rawFile).replace(/^\/+/, '')) || 'index.html';
  if (clean.startsWith('..') || clean.includes('\0')) {
    res.status(400).type('text/plain').send('Invalid file path.');
    return;
  }
  const file = project.files.find((f) => path.posix.normalize(f.path.replace(/^\.?\//, '')) === clean);
  if (!file) {
    res.status(404).type('text/plain').send(`File "${clean}" was not found in this project.`);
    return;
  }
  const ext = path.extname(clean).slice(1).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (ext === 'html' || ext === 'htm') {
    // Isolate generated preview documents from Lurk's origin, including top-level opens.
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-modals allow-popups');
  }
  if (ext === 'png' && /^[A-Za-z0-9+/=\s]+$/.test(file.content) && !file.content.includes('<')) {
    res.send(Buffer.from(file.content, 'base64'));
    return;
  }
  res.send(ext === 'html' || ext === 'htm' ? injectPreviewRuntime(file.content) : file.content);
}

export function registerPreviewRoutes(app: Express): void {
  const redirectPreviewSlash = (req: Request, res: Response) => {
    const pathname = previewPathname(req);
    if (!pathname.endsWith('/')) {
      res.redirect(302, `${pathname}/${previewSearch(req)}`);
      return;
    }
    servePreview(req, res);
  };
  app.get('/api/preview/:token', redirectPreviewSlash);
  app.get('/api/preview/:token/', servePreview);
  app.get('/api/preview/:token/*', servePreview);
}
