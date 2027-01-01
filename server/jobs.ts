import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { config } from './config';
import { sanitizePublicEvent, sanitizePublicText } from './publicCopy';

export type JobKind = 'build' | 'iterate' | 'chat';
export type JobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface AgentJobSnapshot {
  id: string;
  uid: string;
  kind: JobKind;
  projectId?: string;
  status: JobStatus;
  events: Record<string, unknown>[];
  error?: string;
  createdAt: number;
  updatedAt: number;
}

interface AgentJob extends AgentJobSnapshot {
  controller: AbortController;
  listeners: Set<(event: Record<string, unknown>, index: number) => void>;
  /** Guest builds stay in memory only and are never written to disk. */
  ephemeral?: boolean;
}

export type JobRunner = (emit: (event: Record<string, unknown>) => void, signal: AbortSignal) => Promise<void>;

const jobs = new Map<string, AgentJob>();
const JOB_TTL_MS = 6 * 60 * 60 * 1000;

// Render's free instance spins down after 15 minutes without incoming traffic.
// While a build is running, ping our own public URL so a phone that locks or
// leaves the app does not cut the build off.
let awakeTimer: ReturnType<typeof setInterval> | null = null;
function keepInstanceAwakeDuringJobs(): void {
  const base = (process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (!base || awakeTimer) return;
  awakeTimer = setInterval(() => {
    const running = [...jobs.values()].some((job) => job.status === 'running');
    if (!running) {
      if (awakeTimer) clearInterval(awakeTimer);
      awakeTimer = null;
      return;
    }
    fetch(`${base}/`, { signal: AbortSignal.timeout(10000) }).catch(() => {});
  }, 120000);
  const timer = awakeTimer as unknown as { unref?: () => void };
  timer.unref?.();
}

function jobsDir(uid: string): string {
  const dir = path.join(config.dataDir, 'jobs', uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'user');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function jobFile(uid: string, id: string): string {
  return path.join(jobsDir(uid), `${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
}

function persist(job: AgentJob): void {
  if (job.ephemeral) return;
  const snapshot: AgentJobSnapshot = {
    id: job.id,
    uid: job.uid,
    kind: job.kind,
    projectId: job.projectId,
    status: job.status,
    events: job.events.slice(-400),
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
  const file = jobFile(job.uid, job.id);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snapshot), 'utf8');
  fs.renameSync(tmp, file);
}

function loadPersisted(uid: string, id: string): AgentJobSnapshot | null {
  const file = jobFile(uid, id);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as AgentJobSnapshot;
  } catch {
    return null;
  }
}

function pruneOldJobs(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (job.status !== 'running' && job.updatedAt < cutoff) jobs.delete(id);
  }
}

export function getJob(uid: string, id: string): AgentJobSnapshot | null {
  const live = jobs.get(id);
  if (live && live.uid === uid) {
    return {
      id: live.id,
      uid: live.uid,
      kind: live.kind,
      projectId: live.projectId,
      status: live.status,
      events: live.events,
      error: live.error,
      createdAt: live.createdAt,
      updatedAt: live.updatedAt,
    };
  }
  const stored = loadPersisted(uid, id);
  if (!stored) return null;
  if (stored.status === 'running') {
    stored.status = 'failed';
    stored.error = 'The build was interrupted. Please start it again.';
    stored.updatedAt = Date.now();
  }
  return stored;
}

export function listActiveJobs(uid: string): AgentJobSnapshot[] {
  pruneOldJobs();
  const live = [...jobs.values()].filter((job) => job.uid === uid && job.status === 'running');
  return live.map((job) => getJob(uid, job.id)!).filter(Boolean);
}

export function findActiveJobForProject(uid: string, projectId: string): AgentJobSnapshot | null {
  return listActiveJobs(uid).find((job) => job.projectId === projectId) || null;
}

function emitToJob(job: AgentJob, event: Record<string, unknown>): void {
  const clean = sanitizePublicEvent(event);
  job.events.push(clean);
  job.updatedAt = Date.now();
  const index = job.events.length - 1;
  for (const listener of job.listeners) {
    try {
      listener(clean, index);
    } catch {
      // A dropped subscriber must not stop the job.
    }
  }
  const token = clean.type === 'token';
  if ((!token && job.events.length % 4 === 0) || (token && job.events.length % 60 === 0) || clean.type === 'result' || clean.type === 'error' || clean.type === 'done') {
    persist(job);
  }
}

export function startAgentJob(options: {
  uid: string;
  kind: JobKind;
  projectId?: string;
  ephemeral?: boolean;
  run: JobRunner;
}): AgentJobSnapshot {
  pruneOldJobs();
  const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const job: AgentJob = {
    id,
    uid: options.uid,
    kind: options.kind,
    projectId: options.projectId,
    status: 'running',
    events: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    controller: new AbortController(),
    listeners: new Set(),
    ephemeral: options.ephemeral || undefined,
  };
  jobs.set(id, job);
  keepInstanceAwakeDuringJobs();
  emitToJob(job, { type: 'job', jobId: id, projectId: options.projectId || null, kind: options.kind });
  persist(job);

  void (async () => {
    try {
      await options.run((event) => emitToJob(job, event), job.controller.signal);
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
        emitToJob(job, { type: 'cancelled', message: 'Stopped by you.' });
      } else if (job.status === 'running') {
        job.status = 'completed';
      }
    } catch (error) {
      if (job.controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        job.status = 'cancelled';
        emitToJob(job, { type: 'cancelled', message: 'Stopped by you.' });
      } else {
        job.status = 'failed';
        job.error = sanitizePublicText(error instanceof Error ? error.message : 'The build could not finish.');
        emitToJob(job, { type: 'error', message: job.error });
      }
    } finally {
      job.updatedAt = Date.now();
      persist(job);
    }
  })();

  return getJob(options.uid, id)!;
}

export function cancelAgentJob(uid: string, id: string): AgentJobSnapshot | null {
  const job = jobs.get(id);
  if (!job || job.uid !== uid) return getJob(uid, id);
  if (job.status === 'running') {
    job.controller.abort();
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    persist(job);
  }
  return getJob(uid, id);
}

export function subscribeJob(
  uid: string,
  id: string,
  fromIndex: number,
  listener: (event: Record<string, unknown>, index: number) => void
): (() => void) | null {
  const job = jobs.get(id);
  if (!job || job.uid !== uid) return null;
  const start = Math.max(0, fromIndex);
  for (let i = start; i < job.events.length; i++) listener(job.events[i], i);
  job.listeners.add(listener);
  return () => {
    job.listeners.delete(listener);
  };
}

function writeSse(res: Response, event: Record<string, unknown>, index?: number): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    if (typeof index === 'number') res.write(`id: ${index}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  } catch {
    // Connection closed. The job keeps running.
  }
}

/** Stream job events. Client disconnect unsubscribes only; it never cancels the job. */
export function attachJobStream(req: Request, res: Response, uid: string, jobId: string, after = -1): void {
  const live = jobs.get(jobId);
  const snapshot = getJob(uid, jobId);
  if (!snapshot) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof (res as any).flushHeaders === 'function') (res as any).flushHeaders();
  res.write(': connected\n\n');

  const ping = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        // ignore
      }
    }
  }, 8000);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    if (!res.writableEnded) res.end();
  };

  if (!live || live.uid !== uid) {
    for (let i = Math.max(0, after + 1); i < snapshot.events.length; i++) writeSse(res, snapshot.events[i], i);
    if (snapshot.status !== 'running') {
      writeSse(res, { type: snapshot.status === 'cancelled' ? 'cancelled' : snapshot.status === 'failed' ? 'error' : 'job-complete', message: snapshot.error, status: snapshot.status });
    }
    close();
    return;
  }

  const unsubscribe = subscribeJob(uid, jobId, after + 1, (event, index) => {
    writeSse(res, event, index);
    if (event.type === 'result' || event.type === 'done' || event.type === 'error' || event.type === 'cancelled') {
      // Keep the stream open briefly so the client can read the terminal event.
    }
  });

  const finishIfDone = () => {
    const current = jobs.get(jobId);
    if (current && current.status !== 'running') close();
  };
  const doneTimer = setInterval(finishIfDone, 250);

  const onClose = () => {
    unsubscribe?.();
    clearInterval(doneTimer);
    close();
  };
  req.on('close', onClose);
  res.on('close', onClose);
}

export function resetJobsForTests(): void {
  for (const job of jobs.values()) job.controller.abort();
  jobs.clear();
}
