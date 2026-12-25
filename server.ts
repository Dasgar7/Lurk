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
import { getEffectiveIp, getUser } from './server/auth';
import { getGenexAuthStatus, registerGenexAuthRoutes } from './server/genexAuth';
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
import { publicCatalog } from './server/models';
import { injectPreviewRuntime } from './server/previewRuntime';
import { deleteProjectBackend, registerProjectBackendRoutes } from './server/projectBackend';
import { registerOwnerWorkspaceRoutes } from './server/ownerWorkspace';
import { attachJobStream, cancelAgentJob, findActiveJobForProject, getJob, listActiveJobs, startAgentJob } from './server/jobs';
import { refreshModelDiscovery, startModelDiscovery } from './server/modelDiscovery';
import { refreshGnxHealth, routeModels } from './server/modelRouter';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

function inferFileLanguage(filePath: string, given: unknown): 'html' | 'css' | 'javascript' | 'json' | 'markdown' | 'plaintext' {
  if (['html', 'css', 'javascript', 'json', 'markdown', 'plaintext'].includes(String(given))) {
    return given as 'html' | 'css' | 'javascript' | 'json' | 'markdown' | 'plaintext';
  }
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'plaintext';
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
      language: inferFileLanguage(String(f.path), f.language),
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
    builtWith: 'Lurk',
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
    builtWith: 'Lurk',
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
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            "'unsafe-eval'",
            'https://accounts.google.com',
            'https://apis.google.com',
            'https://www.gstatic.com',
            'https://telegram.org',
            'blob:',
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
          mediaSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
          workerSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'https:', 'http:', 'ws:', 'wss:'],
          frameSrc: [
            "'self'",
            'blob:',
            'https://accounts.google.com',
            'https://*.google.com',
            'https://github.com',
            'https://*.github.com',
            'https://www.facebook.com',
            'https://*.facebook.com',
            'https://oauth.telegram.org',
            'https://t.me',
            'https:',
          ],
          frameAncestors: ["*"],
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
  // Sandboxed previews run as an opaque origin (`null`) and still need LurkApp APIs.
  app.use('/api/app', (req, res, next) => {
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
  });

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
    if (ext === 'html' || ext === 'htm') {
      // Isolate generated preview documents from Lurk's origin, including top-level opens.
      res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-modals allow-popups');
    }
    if (ext === 'png' && /^[A-Za-z0-9+/=\s]+$/.test(file.content) && !file.content.includes('<')) {
      res.send(Buffer.from(file.content, 'base64'));
      return;
    }
    res.send(ext === 'html' || ext === 'htm' ? injectPreviewRuntime(file.content) : file.content);
  };
  app.get('/api/preview/:token', servePreview);
  app.get('/api/preview/:token/*', servePreview);

  // ---- Per-project generated-app backend, scoped by preview token ----
  registerProjectBackendRoutes(app);

  // ---- Owner-only project history and live data inspector ----
  registerOwnerWorkspaceRoutes(app);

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
      brain: 'Lurk',
      smithUrl: config.gnxSmithUrl,
      smithReachable: smith.ok,
      smithStatus: smith.status ?? null,
      browserAvailable: browserService.isAvailable(),
      browserError: browserService.getLaunchError(),
      genexAuthConnected: getGenexAuthStatus().connected,
      genexProviders: getGenexAuthStatus().providers.map((provider) => ({ id: provider.id, enabled: provider.enabled })),
      free: true,
      features: ['Agent Builder', 'Real Browser', 'Per-user Browser Sessions'],
    });
  });

  app.get('/api/models', (_req: Request, res: Response) => {
    res.json({ models: publicCatalog() });
  });

  // Free model discovery: fetches the provider lists and returns only free models.
  app.get('/api/models/discovered', async (_req: Request, res: Response) => {
    const models = await refreshModelDiscovery(true);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      count: models.length,
      models: models.map((model) => ({ id: model.id, label: model.label, provider: model.provider, free: true })),
    });
  });

  // Internal routing: Lurk picks the model for each task, the user never picks one.
  app.get('/api/models/router', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      tasks: {
        plan: routeModels('plan').slice(0, 3),
        code: routeModels('code').slice(0, 3),
        style: routeModels('style').slice(0, 3),
        chat: routeModels('chat').slice(0, 3),
        repair: routeModels('repair').slice(0, 3),
        research: routeModels('research').slice(0, 3),
      },
    });
  });

  app.post('/api/gnx-smith/ping', agentLimiter, async (_req: Request, res: Response) => {
    const started = Date.now();
    try {
      const result = await callGnxSmith(
        [
          { role: 'system', content: 'You are Lurk. Reply with one short word.' },
          { role: 'user', content: 'Say ready.' },
        ],
        { maxTokens: 12, temperature: 0, timeoutMs: 35_000, attempts: 3 }
      );
      res.json({ ok: true, message: `Lurk is ready: "${result.text.slice(0, 40)}"`, latencyMs: Date.now() - started, attempts: result.attempts });
    } catch (error) {
      res.status(503).json({ ok: false, message: error instanceof Error ? error.message : 'Lurk did not answer.', latencyMs: Date.now() - started });
    }
  });

  // ---- Auth (one Genex account for every Genex app) ----
  registerGenexAuthRoutes(app);

  app.post('/api/auth/anonymous', (req: Request, res: Response) => {
    const user = getUser(req, res);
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

  // ---- Projects (stored per signed Lurk user id; guests have none) ----
  app.get('/api/projects', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ projects: [] });
      return;
    }
    const projects = listProjects(user.id).map((p) => previewWithPath(user.id, p));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ projects });
  });

  app.get('/api/projects/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to open projects.' });
      return;
    }
    const project = loadProject(user.id, req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: previewWithPath(user.id, project) });
  });

  app.put('/api/projects/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to save projects.' });
      return;
    }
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
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to manage projects.' });
      return;
    }
    const ok = deleteProject(user.id, String(req.params.id));
    if (ok) deleteProjectBackend(user.id, String(req.params.id));
    res.json({ ok });
  });

  app.post('/api/projects/:id/preview-token', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to open projects.' });
      return;
    }
    const project = loadProject(user.id, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const withPath = previewWithPath(user.id, project);
    saveProject(user.id, withPath);
    res.json({ previewPath: withPath.previewPath });
  });

  // ---- Agent jobs: execution is independent of the HTTP/SSE connection ----
  app.post('/api/agent/build', agentLimiter, (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to build and save projects.' });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 16000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Describe what you want to build.' });
      return;
    }
    const projectId = typeof req.body?.projectId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(req.body.projectId) ? req.body.projectId : undefined;
    const job = startAgentJob({
      uid: user.id,
      kind: 'build',
      projectId,
      run: (emit, signal) => runBuildAgent({ uid: user.id, prompt, projectId, signal, emit }).then(() => undefined),
    });
    attachJobStream(req, res, user.id, job.id, -1);
  });

  app.post('/api/agent/iterate', agentLimiter, (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to change saved projects.' });
      return;
    }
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
    const job = startAgentJob({
      uid: user.id,
      kind: 'iterate',
      projectId,
      run: (emit, signal) => runIterateAgent({ uid: user.id, projectId, message, signal, emit }).then(() => undefined),
    });
    attachJobStream(req, res, user.id, job.id, -1);
  });

  app.post('/api/agent/chat', agentLimiter, (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to chat in projects.' });
      return;
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    if (!message) {
      res.status(400).json({ error: 'Write a message first.' });
      return;
    }
    const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : undefined;
    const job = startAgentJob({
      uid: user.id,
      kind: 'chat',
      projectId,
      run: (emit, signal) =>
        runChatAgent({
          uid: user.id,
          message,
          history: Array.isArray(req.body?.history) ? req.body.history : [],
          projectId,
          signal,
          emit,
        }),
    });
    attachJobStream(req, res, user.id, job.id, -1);
  });

  app.get('/api/agent/jobs/active', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to view builds.' });
      return;
    }
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const jobs = projectId ? [findActiveJobForProject(user.id, projectId)].filter(Boolean) : listActiveJobs(user.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ jobs });
  });

  app.get('/api/agent/jobs/:id', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to view builds.' });
      return;
    }
    const job = getJob(user.id, String(req.params.id));
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ job });
  });

  app.get('/api/agent/jobs/:id/stream', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to view builds.' });
      return;
    }
    const after = Number(req.query.after);
    attachJobStream(req, res, user.id, String(req.params.id), Number.isFinite(after) ? after : -1);
  });

  app.post('/api/agent/jobs/:id/cancel', (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== 'user') {
      res.status(401).json({ error: 'Sign in to stop a build.' });
      return;
    }
    const job = cancelAgentJob(user.id, String(req.params.id));
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    res.json({ job });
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
    startModelDiscovery();
    void refreshGnxHealth();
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
