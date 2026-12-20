import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config, validateStartupConfig } from './server/config';
import {
  attachAuthSessionCookie,
  clearAuthSessionCookie,
  getEffectiveIp,
  getUser,
} from './server/auth';
import { browserService, type ViewportDevice } from './server/browserService';
import { checkGnxSmithHealth, callGnxSmith } from './server/gnxSmithClient';
import {
  deleteProject,
  ensurePreviewToken,
  listProjects,
  loadProject,
  saveProject,
  signPreviewToken,
  verifyPreviewToken,
  type LurkProject,
} from './server/projects';
import { runBuildAgent, runChatAgent, runIterateAgent, internalPreviewUrl } from './server/agent';
import { publicCatalog, findModel } from './server/models';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseApiKey(): string {
  const fromEnv = (process.env.FIREBASE_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { apiKey?: string };
      if (parsed?.apiKey) return String(parsed.apiKey).trim();
    }
  } catch {
    // Ignore missing config.
  }
  return '';
}
const firebaseApiKey = loadFirebaseApiKey();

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

function previewWithPath(uid: string, project: LurkProject): LurkProject & { previewPath: string } {
  const token = ensurePreviewToken(uid, project);
  return { ...project, previewPath: `/api/preview/${encodeURIComponent(token)}/index.html` };
}

function openSse(req: Request, res: Response): { emit: (event: Record<string, unknown>) => void; close: () => void; signal: AbortSignal } {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof (res as any).flushHeaders === 'function') (res as any).flushHeaders();
  const emit = (event: Record<string, unknown>) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      // Connection closed.
    }
  };
  res.write(': connected\n\n');
  const controller = new AbortController();
  const ping = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        // ignore
      }
    }
  }, 8000);
  res.on('close', () => {
    clearInterval(ping);
    if (!res.writableEnded) controller.abort();
  });
  req.on('aborted', () => controller.abort());
  return {
    emit,
    signal: controller.signal,
    close: () => {
      clearInterval(ping);
      if (!res.writableEnded) res.end();
    },
  };
}

function normalizeProjectInput(body: any, uid: string, id: string, existing: LurkProject | null): LurkProject | null {
  if (!body || typeof body !== 'object') return null;
  const files = Array.isArray(body.files) ? body.files : existing?.files;
  if (!Array.isArray(files)) return null;
  const now = Date.now();
  const cleanFiles = files
    .filter((f: any) => f && typeof f.path === 'string' && typeof f.content === 'string')
    .slice(0, 80)
    .map((f: any) => ({
      path: String(f.path).replace(/^\/+/, '').slice(0, 160),
      language: ['html', 'css', 'javascript', 'json', 'markdown', 'plaintext'].includes(f.language) ? f.language : 'plaintext',
      content: String(f.content).slice(0, 1_500_000),
      updatedAt: typeof f.updatedAt === 'number' ? f.updatedAt : now,
    }));
  if (!cleanFiles.length) return null;
  const base: LurkProject = existing || {
    id,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Untitled project',
    prompt: typeof body.prompt === 'string' ? body.prompt.slice(0, 4000) : '',
    summary: typeof body.summary === 'string' ? body.summary.slice(0, 300) : '',
    archetype: body.archetype || 'landing',
    spec: body.spec || {
      archetype: body.archetype || 'landing',
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Untitled project',
      tagline: '',
      prompt: '',
      primary: '#7c3aed',
      accent: '#ec4899',
      storageKey: `lurk_${id}`,
      features: [],
      seed: [],
      palette: 'violet',
    },
    files: cleanFiles,
    messages: [],
    createdAt: now,
    updatedAt: now,
    builtWith: 'GNX Smith',
  };
  return {
    ...base,
    ...(body.name ? { name: String(body.name).slice(0, 80) } : {}),
    ...(body.summary ? { summary: String(body.summary).slice(0, 300) } : {}),
    ...(body.spec ? { spec: body.spec } : {}),
    ...(Array.isArray(body.messages) ? { messages: body.messages.slice(-80) } : {}),
    id,
    files: cleanFiles,
    updatedAt: now,
    builtWith: 'GNX Smith',
    previewToken: existing?.previewToken || signPreviewToken(uid, id),
  };
}

async function startServer() {
  for (const warning of validateStartupConfig().warnings) console.warn(warning);
  const app = express();
  const PORT = config.port;
  app.set('trust proxy', 1);

  app.use(
    helmet({
      frameguard: false,
      crossOriginOpenerPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://apis.google.com', 'https://www.gstatic.com', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
          mediaSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
          workerSrc: ["'self'", 'blob:'],
          connectSrc: [
            "'self'",
            'https:',
            'http:',
            'ws:',
            'wss:',
            'https://identitytoolkit.googleapis.com',
            'https://securetoken.googleapis.com',
            'https://firestore.googleapis.com',
            'wss://firestore.googleapis.com',
          ],
          frameSrc: [
            "'self'",
            'blob:',
            'https://*.firebaseapp.com',
            'https://accounts.google.com',
            'https://*.google.com',
            'https://github.com',
            'https://*.github.com',
            'https:',
          ],
          frameAncestors: ["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'", 'https:'],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  const corsDelegate: cors.CorsOptionsDelegate<Request> = (req, callback) => {
    const origin = req.headers.origin;
    if (!origin) return callback(null, { origin: false });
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
  app.use('/api', cors(corsDelegate));

  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 360,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.', status: 429 },
  });
  app.use('/api', generalLimiter);
  const agentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    keyGenerator: (req) => `${getEffectiveIp(req)}:${getUser(req).id}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many agent requests. Please wait a moment.', status: 429 },
  });

  app.use(express.json({ limit: '12mb' }));

  // ---- Opaque preview host: serves a saved project without Lurk login cookies ----
  const servePreview = (req: Request, res: Response) => {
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
    res.send(file.content);
  };
  app.get('/api/preview/:token', servePreview);
  app.get('/api/preview/:token/*', servePreview);

  // ---- Attach identity cookie for every API call ----
  app.use((req, _res, next) => {
    getUser(req, _res);
    next();
  });

  // ---- Health & model status ----
  app.get('/api/health', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const smith = await checkGnxSmithHealth(5000);
    res.json({
      ok: true,
      service: 'Lurk',
      brain: 'GNX Smith',
      smithUrl: config.gnxSmithUrl,
      smithReachable: smith.ok,
      smithStatus: smith.status ?? null,
      browserAvailable: browserService.isAvailable(),
      browserError: browserService.getLaunchError(),
      free: true,
      features: ['GNX Smith', 'Agent Builder', 'Real Browser', 'Per-user Browser Sessions'],
    });
  });

  app.get('/api/models', (_req: Request, res: Response) => {
    res.json({ models: publicCatalog() });
  });

  app.post('/api/gnx-smith/ping', agentLimiter, async (_req: Request, res: Response) => {
    const started = Date.now();
    try {
      const result = await callGnxSmith(
        [
          { role: 'system', content: 'You are GNX Smith. Reply with one short word.' },
          { role: 'user', content: 'Say ready.' },
        ],
        { maxTokens: 12, temperature: 0, timeoutMs: 35_000, attempts: 3 }
      );
      res.json({ ok: true, message: `GNX Smith is ready: "${result.text.slice(0, 40)}"`, latencyMs: Date.now() - started, attempts: result.attempts });
    } catch (error) {
      res.status(503).json({ ok: false, message: error instanceof Error ? error.message : 'GNX Smith did not answer.', latencyMs: Date.now() - started });
    }
  });

  // ---- Auth ----
  app.post('/api/auth/anonymous', (_req: Request, res: Response) => {
    const user = getUser(_req, res);
    res.json({ user: { uid: user.id, kind: user.kind } });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind === 'user') {
      res.json({
        user: {
          uid: user.id,
          email: user.email || null,
          displayName: user.displayName || null,
          photoURL: user.photoURL || null,
          providerId: user.providerId || null,
        },
      });
      return;
    }
    res.json({ user: null });
  });

  app.post('/api/auth/session', async (req: Request, res: Response) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken || idToken.length > 8192) {
      res.status(400).json({ error: 'Missing or invalid sign-in token.' });
      return;
    }
    if (!firebaseApiKey) {
      res.status(503).json({ error: 'Sign-in is not configured on the server.' });
      return;
    }
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!lookupRes.ok) {
        res.status(401).json({ error: 'Invalid or expired sign-in. Please try again.' });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          displayName?: string;
          photoUrl?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const fbUser = lookupData?.users?.[0];
      if (!fbUser?.localId) {
        res.status(401).json({ error: 'Unable to verify this account.' });
        return;
      }
      const sessionPayload = {
        uid: fbUser.localId,
        email: fbUser.email || undefined,
        displayName: fbUser.displayName || fbUser.email || 'Builder',
        photoURL: fbUser.photoUrl || undefined,
        providerId: fbUser.providerUserInfo?.[0]?.providerId || 'firebase',
      };
      attachAuthSessionCookie(req, res, sessionPayload);
      res.json({
        user: {
          uid: sessionPayload.uid,
          email: sessionPayload.email || null,
          displayName: sessionPayload.displayName || null,
          photoURL: sessionPayload.photoURL || null,
          providerId: sessionPayload.providerId,
        },
      });
    } catch {
      res.status(500).json({ error: 'Could not verify your sign-in right now.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearAuthSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---- Projects (stored per signed Lurk user id) ----
  app.get('/api/projects', (req: Request, res: Response) => {
    const user = getUser(req, res);
    const projects = listProjects(user.id).map((p) => previewWithPath(user.id, p));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ projects });
  });

  app.get('/api/projects/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    const project = loadProject(user.id, req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: previewWithPath(user.id, project) });
  });

  app.put('/api/projects/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    const id = String(req.params.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const existing = loadProject(user.id, id);
    const clean = normalizeProjectInput(req.body, user.id, id, existing);
    if (!clean) {
      res.status(400).json({ error: 'Project files are missing or invalid.' });
      return;
    }
    saveProject(user.id, clean);
    res.json({ project: previewWithPath(user.id, clean) });
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    const ok = deleteProject(user.id, String(req.params.id));
    res.json({ ok });
  });

  app.post('/api/projects/:id/preview-token', (req: Request, res: Response) => {
    const user = getUser(req, res);
    const project = loadProject(user.id, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const withPath = previewWithPath(user.id, project);
    saveProject(user.id, withPath);
    res.json({ previewPath: withPath.previewPath });
  });

  // ---- Agent: build / iterate / chat (Server-Sent Events) ----
  app.post('/api/agent/build', agentLimiter, async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 16000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Describe what you want to build.' });
      return;
    }
    const projectId = typeof req.body?.projectId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(req.body.projectId) ? req.body.projectId : undefined;
    const sse = openSse(req, res);
    try {
      const model = typeof req.body?.model === 'string' ? findModel(req.body.model).id : undefined;
      await runBuildAgent({ uid: user.id, prompt, projectId, model, signal: sse.signal, emit: sse.emit });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        sse.emit({ type: 'error', message: error instanceof Error ? error.message : 'The build could not finish.' });
      }
    } finally {
      sse.close();
    }
  });

  app.post('/api/agent/iterate', agentLimiter, async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    if (!projectId || !message) {
      res.status(400).json({ error: 'A project and a change request are required.' });
      return;
    }
    if (!loadProject(user.id, projectId)) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const sse = openSse(req, res);
    try {
      const model = typeof req.body?.model === 'string' ? findModel(req.body.model).id : undefined;
      await runIterateAgent({ uid: user.id, projectId, message, model, signal: sse.signal, emit: sse.emit });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        sse.emit({ type: 'error', message: error instanceof Error ? error.message : 'The update could not finish.' });
      }
    } finally {
      sse.close();
    }
  });

  app.post('/api/agent/chat', agentLimiter, async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    if (!message) {
      res.status(400).json({ error: 'Write a message first.' });
      return;
    }
    const sse = openSse(req, res);
    try {
      await runChatAgent({
        uid: user.id,
        message,
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        projectId: typeof req.body?.projectId === 'string' ? req.body.projectId : undefined,
        model: typeof req.body?.model === 'string' ? findModel(req.body.model).id : undefined,
        signal: sse.signal,
        emit: sse.emit,
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        sse.emit({ type: 'error', message: error instanceof Error ? error.message : 'GNX Smith could not answer right now.' });
      }
    } finally {
      sse.close();
    }
  });

  // ---- Real browser workspace (per-user, persistent, private) ----
  app.get('/api/browser/state', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const includeScreenshot = req.query.screenshot !== '0';
    const state = await browserService.getState(user.id, includeScreenshot);
    res.setHeader('Cache-Control', 'no-store');
    res.json(state);
  });

  app.post('/api/browser/navigate', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const url = typeof req.body?.url === 'string' ? req.body.url.slice(0, 2000) : '';
    const state = await browserService.navigate(user.id, url, typeof req.body?.tabId === 'string' ? req.body.tabId : undefined);
    res.json(state);
  });

  app.post('/api/browser/tab', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const action = String(req.body?.action || '');
    const tabId = typeof req.body?.tabId === 'string' ? req.body.tabId : '';
    if (action === 'open') {
      res.json(await browserService.newTab(user.id));
      return;
    }
    if (action === 'select') {
      res.json(await browserService.selectTab(user.id, tabId));
      return;
    }
    if (action === 'close') {
      res.json(await browserService.closeTab(user.id, tabId));
      return;
    }
    if (action === 'project') {
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : '';
      const project = loadProject(user.id, projectId);
      if (!project) {
        res.status(404).json({ ok: false, available: true, error: 'Project not found for this user.', tabs: [], snapshot: null });
        return;
      }
      const token = ensurePreviewToken(user.id, project);
      const state = await browserService.openProject(user.id, projectId, internalPreviewUrl(token));
      res.json(state);
      return;
    }
    res.status(400).json({ error: 'Unknown tab action.' });
  });

  app.post('/api/browser/action', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const state = await browserService.action(user.id, {
      action: typeof req.body?.action === 'string' ? req.body.action : '',
      tabId: typeof req.body?.tabId === 'string' ? req.body.tabId : undefined,
      x: typeof req.body?.x === 'number' ? req.body.x : undefined,
      y: typeof req.body?.y === 'number' ? req.body.y : undefined,
      selector: typeof req.body?.selector === 'string' ? req.body.selector.slice(0, 300) : undefined,
      text: typeof req.body?.text === 'string' ? req.body.text.slice(0, 2000) : undefined,
      key: typeof req.body?.key === 'string' ? req.body.key.slice(0, 40) : undefined,
      deltaY: typeof req.body?.deltaY === 'number' ? req.body.deltaY : undefined,
    });
    res.json(state);
  });

  app.post('/api/browser/viewport', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const device = ['desktop', 'mobile', 'tablet'].includes(String(req.body?.device)) ? (req.body.device as ViewportDevice) : 'desktop';
    res.json(await browserService.setViewport(user.id, device));
  });

  app.post('/api/browser/reset', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    res.json(await browserService.reset(user.id));
  });

  app.post('/api/browser/close', async (req: Request, res: Response) => {
    const user = getUser(req, res);
    await browserService.closeUser(user.id);
    res.json({ ok: true });
  });

  // API 404 for unknown routes (never fall through to the SPA HTML).
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const isHmrDisabled = process.env.DISABLE_HMR === 'true' || process.env.DISABLE_HMR === '1';
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: isHmrDisabled ? false : undefined },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(process.cwd(), 'dist')) ? path.join(process.cwd(), 'dist') : path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lurk server running on http://0.0.0.0:${PORT}`);
    console.log(`[GNX Smith] ${config.gnxSmithUrl} · free, no API key`);
    browserService.launch().catch(() => {});
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] ${signal} received. Closing browser sessions.`);
    await browserService.closeAll().catch(() => {});
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error('[Server] Failed to start:', error);
  process.exit(1);
});
