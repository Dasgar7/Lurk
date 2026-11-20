import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestAgentChat } from '../src/utils/agentChatClient';

function sseResponse(frames: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('requestAgentChat', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('parses streamed progress events and the final answer', async () => {
    const progress: Array<{ phase: string; chars: number }> = [];
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"progress","phase":"waiting","charsOrSec":0}\n\n',
        'data: {"type":"progress","phase":"thinking","charsOrSec":12}\n\n',
        'data: {"type":"progress","phase":"writing","charsOrSec":48}\n\n',
        'data: {"type":"result","data":{"intent":"question","reply":"Promises are async values.","modelUsed":"Kimi K3"}}\n\n',
      ])
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await requestAgentChat({ message: 'what is a promise?' }, (phase, chars) =>
      progress.push({ phase, chars })
    );

    expect(result.intent).toBe('question');
    expect(result.reply).toBe('Promises are async values.');
    expect(result.modelUsed).toBe('Kimi K3');
    expect(progress).toEqual([
      { phase: 'waiting', chars: 0 },
      { phase: 'thinking', chars: 12 },
      { phase: 'writing', chars: 48 },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('handles SSE frames split across chunks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"pro',
          'gress","phase":"writing","charsOrSec":7}\n\ndata: {"type":"result",',
          '"data":{"intent":"question","reply":"Split frames still parse."}}\n\n',
        ])
      )
    );

    const result = await requestAgentChat({ message: 'hi' });
    expect(result.reply).toBe('Split frames still parse.');
  });

  it('falls back to plain JSON fast-path responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ intent: 'action', actions: [{ type: 'open_preview' }], reply: 'Preview is open.' })
      )
    );

    const result = await requestAgentChat({ message: 'show me the preview' });
    expect(result.intent).toBe('action');
    expect(result.actions?.[0]?.type).toBe('open_preview');
  });

  it('surfaces streamed error events instead of returning an empty reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse(['data: {"type":"error","message":"The selected model returned no reply."}\n\n'])
      )
    );

    await expect(requestAgentChat({ message: 'hello' })).rejects.toThrow(
      'The selected model returned no reply.'
    );
  });

  it('throws when the stream ends without a result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse(['data: {"type":"progress","phase":"waiting","charsOrSec":0}\n\n']))
    );

    await expect(requestAgentChat({ message: 'hello' })).rejects.toThrow(/ended before/);
  });

  it('reports HTTP failures with the server message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'NVIDIA API key for Kimi K3 is not configured.' }, 401))
    );

    await expect(requestAgentChat({ message: 'hello' })).rejects.toThrow(
      'NVIDIA API key for Kimi K3 is not configured.'
    );
  });
});
