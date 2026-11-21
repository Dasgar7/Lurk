import type { ChatMessage, Project } from '../types/lurk';

/** Store a message without starting an agent or creating an assistant reply. */
export function createUserMessage(text: string, now = Date.now()): ChatMessage {
  return { id: `msg-user-${crypto.randomUUID()}`, role: 'user', content: text.trim(), timestamp: now };
}

export function createMessageConversation(text: string, now = Date.now()): Project {
  const message = createUserMessage(text, now);
  return {
    id: `chat-${crypto.randomUUID()}`,
    name: message.content.length > 32 ? `${message.content.slice(0, 32).trim()}…` : message.content,
    prompt: message.content,
    type: 'App',
    kind: 'static',
    summary: 'Chat conversation',
    createdAt: now,
    updatedAt: now,
    todos: [],
    files: [],
    activities: [],
    messages: [message],
    suggestions: [],
    buildPhase: 'idle',
  };
}

export function appendUserMessage(project: Project, text: string, now = Date.now()): Project {
  return { ...project, updatedAt: now, messages: [...project.messages, createUserMessage(text, now)] };
}
