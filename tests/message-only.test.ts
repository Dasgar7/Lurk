import { describe, expect, it } from 'vitest';
import { appendUserMessage, createMessageConversation } from '../src/utils/messageOnly';

describe('message-only conversations', () => {
  it('starts a conversation with only the submitted user message', () => {
    const project = createMessageConversation('  Build a game  ', 100);
    expect(project.messages.map(({ role, content }) => ({ role, content }))).toEqual([
      { role: 'user', content: 'Build a game' },
    ]);
    expect(project.files).toEqual([]);
    expect(project.activities).toEqual([]);
    expect(project.buildPhase).toBe('idle');
  });

  it('appends another user message without modifying existing messages or files', () => {
    const original = createMessageConversation('Hi', 100);
    const updated = appendUserMessage(original, '  Again  ', 200);
    expect(updated.messages.map((message) => message.role)).toEqual(['user', 'user']);
    expect(updated.messages[1].content).toBe('Again');
    expect(updated.updatedAt).toBe(200);
    expect(original.messages).toHaveLength(1);
    expect(updated.files).toEqual(original.files);
  });
});
