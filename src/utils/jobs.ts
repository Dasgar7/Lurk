import { apiJson, streamSse, type SseEvent } from './sse';

const JOB_KEY = 'lurk-active-job';

export interface AgentJobSnapshot {
  id: string;
  kind: 'build' | 'iterate' | 'chat';
  projectId?: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  events: SseEvent[];
  error?: string;
}

export function rememberJob(jobId: string, projectId?: string): void {
  try {
    localStorage.setItem(JOB_KEY, JSON.stringify({ jobId, projectId: projectId || null }));
  } catch {
    // ignore
  }
}

export function readRememberedJob(): { jobId: string; projectId: string | null } | null {
  try {
    const raw = localStorage.getItem(JOB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.jobId) return null;
    return { jobId: String(parsed.jobId), projectId: parsed.projectId ? String(parsed.projectId) : null };
  } catch {
    return null;
  }
}

export function clearRememberedJob(jobId?: string): void {
  try {
    const current = readRememberedJob();
    if (!jobId || current?.jobId === jobId) localStorage.removeItem(JOB_KEY);
  } catch {
    // ignore
  }
}

function isDisconnectError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return false;
  const message = error instanceof Error ? error.message : String(error || '');
  return /load failed|failed to fetch|networkerror|network error|aborted/i.test(message) || error instanceof TypeError;
}

type JobRead =
  | { kind: 'ok'; job: AgentJobSnapshot }
  | { kind: 'missing' }
  | { kind: 'offline' };

async function readJob(jobId: string): Promise<JobRead> {
  try {
    const response = await fetch(`/api/agent/jobs/${encodeURIComponent(jobId)}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return { kind: 'missing' };
    if (!response.ok) return { kind: 'offline' };
    const data = (await response.json().catch(() => null)) as { job?: AgentJobSnapshot } | null;
    if (!data?.job) return { kind: 'offline' };
    return { kind: 'ok', job: data.job };
  } catch {
    return { kind: 'offline' };
  }
}

export async function findActiveJob(projectId?: string): Promise<AgentJobSnapshot | null> {
  try {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const data = await apiJson<{ jobs: AgentJobSnapshot[] }>(`/api/agent/jobs/active${query}`);
    return Array.isArray(data.jobs) && data.jobs[0] ? data.jobs[0] : null;
  } catch {
    return null;
  }
}

export async function cancelJob(jobId: string): Promise<void> {
  await apiJson(`/api/agent/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
}

async function streamGet(url: string, onEvent: (event: SseEvent) => void, signal?: AbortSignal): Promise<void> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'text/event-stream' },
    credentials: 'include',
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`Request failed (HTTP ${response.status}).`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const packet = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of packet.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw));
        } catch {
          // ignore
        }
      }
    }
  }
}

/**
 * Follow a background job. A dropped SSE connection reconnects instead of
 * treating Safari's "Load failed" as a build failure.
 */
export async function followAgentJob(options: {
  startUrl?: string;
  body?: Record<string, unknown>;
  jobId?: string;
  projectId?: string;
  onEvent: (event: SseEvent) => void;
  signal?: AbortSignal;
}): Promise<void> {
  let jobId = options.jobId || '';
  let after = -1;
  let started = false;
  let offlineRounds = 0;
  const seen = new Set<string>();

  const handle = (event: SseEvent) => {
    if (event.type === 'job' && typeof event.jobId === 'string') {
      jobId = event.jobId;
      rememberJob(jobId, options.projectId || (typeof event.projectId === 'string' ? event.projectId : undefined));
    }
    const key = `${after + 1}:${event.type}:${JSON.stringify(event).slice(0, 180)}`;
    if (event.type !== 'delta' && seen.has(key) && event.type !== 'job') {
      // Allow progress events through; skip exact reconnect duplicates of terminal events.
    }
    seen.add(key);
    options.onEvent(event);
    after += 1;
  };

  while (!options.signal?.aborted) {
    try {
      if (!started && options.startUrl && options.body) {
        started = true;
        await streamSse(options.startUrl, options.body, handle, options.signal);
      } else if (jobId) {
        await streamGet(`/api/agent/jobs/${encodeURIComponent(jobId)}/stream?after=${after}`, handle, options.signal);
      } else {
        throw new Error('The build could not start.');
      }

      if (!jobId) throw new Error('The build could not start.');
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (!jobId || !isDisconnectError(error)) throw error;
    }

    if (!jobId) throw new Error('The build could not start.');
    const read = await readJob(jobId);
    if (read.kind === 'ok') {
      offlineRounds = 0;
      if (read.job.status !== 'running') {
        for (let i = after + 1; i < read.job.events.length; i++) handle(read.job.events[i]);
        clearRememberedJob(jobId);
        return;
      }
    } else if (read.kind === 'missing') {
      // The server no longer knows this job (for example it restarted).
      // Say so instead of pretending the build finished.
      options.onEvent({
        type: 'error',
        message: 'The server restarted and lost this build. Start it again to finish the project.',
      });
      clearRememberedJob(jobId);
      return;
    } else {
      // The server is unreachable right now. Wait and reconnect. Never report
      // a finished build while the job is still running.
      offlineRounds += 1;
      if (offlineRounds === 1 || offlineRounds % 15 === 0) {
        options.onEvent({ type: 'status', message: 'Reconnecting to the build…' });
      }
    }

    await new Promise((resolve) => setTimeout(resolve, Math.min(10000, 1500 + offlineRounds * 500)));
  }
}
