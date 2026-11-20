import type { WebSearchSource } from '../types/lurk';
import type { AgentActionPayload } from './agentActionDispatcher';

export interface AgentChatReply {
  intent?: 'question' | 'build' | 'action';
  reply?: string;
  sources?: WebSearchSource[];
  actions?: AgentActionPayload[];
  modelUsed?: string;
}

/**
 * Calls /api/agent/chat and transparently handles both the JSON fast-path
 * responses and the SSE stream that reports live model progress
 * (waiting -> thinking -> writing).
 */
export async function requestAgentChat(
  body: Record<string, unknown>,
  onProgress?: (
    phase: 'waiting' | 'thinking' | 'writing',
    charsOrSec: number
  ) => void
): Promise<AgentChatReply> {
  const response = await fetch('/api/agent/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorData = await response
      .json()
      .catch(() => ({} as Record<string, unknown>));
    const message =
      (typeof errorData?.error === 'string' && errorData.error) ||
      (typeof errorData?.message === 'string' && errorData.message) ||
      `Lurk could not reach the model (HTTP ${response.status}).`;
    throw new Error(message);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    return (await response.json()) as AgentChatReply;
  }
  if (!response.body) {
    throw new Error('The live response stream was unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AgentChatReply | null = null;
  let streamError: string | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const packet = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const dataLine = packet
        .split('\n')
        .find((line) => line.startsWith('data:'));
      if (!dataLine) continue;
      let event: Record<string, any>;
      try {
        event = JSON.parse(dataLine.slice(5).trim());
      } catch {
        continue;
      }
      if (event.type === 'progress') {
        const phase: 'waiting' | 'thinking' | 'writing' =
          event.phase === 'writing'
            ? 'writing'
            : event.phase === 'thinking'
            ? 'thinking'
            : 'waiting';
        onProgress?.(phase, Number(event.charsOrSec) || 0);
      } else if (event.type === 'result') {
        result = (event.data || {}) as AgentChatReply;
      } else if (event.type === 'error') {
        streamError =
          typeof event.message === 'string' && event.message
            ? event.message
            : 'The model could not complete the response.';
      }
    }
  }

  if (streamError) throw new Error(streamError);
  if (!result) {
    throw new Error('The response stream ended before Lurk received an answer.');
  }
  return result;
}
