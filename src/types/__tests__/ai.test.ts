import { describe, it, expect } from 'vitest';
import { createConversation, createMessage } from '../ai';

describe('createConversation', () => {
  it('should create an AIConversation with required fields', () => {
    const conv = createConversation({
      id: 'conv-1',
      noteId: '/kb/foo.md',
    });

    expect(conv.id).toBe('conv-1');
    expect(conv.noteId).toBe('/kb/foo.md');
    expect(conv.messages).toEqual([]);
    expect(conv.model).toBe('default');
    expect(conv.createdAt).toBeTruthy();
    expect(conv.updatedAt).toBeTruthy();
  });

  it('should accept an initial message', () => {
    const conv = createConversation({
      id: 'conv-2',
      noteId: '/kb/bar.md',
      model: 'gpt-4',
      initialMessage: 'Hello',
    });

    expect(conv.model).toBe('gpt-4');
    expect(conv.messages).toHaveLength(1);
    expect(conv.messages[0].role).toBe('user');
    expect(conv.messages[0].content).toBe('Hello');
  });
});

describe('createMessage', () => {
  it('should create a user message', () => {
    const msg = createMessage('user', 'What is this?');
    expect(msg.role).toBe('user');
    expect(msg.content).toBe('What is this?');
    expect(msg.timestamp).toBeTruthy();
  });

  it('should create an assistant message', () => {
    const msg = createMessage('assistant', 'This is a note.');
    expect(msg.role).toBe('assistant');
    expect(msg.content).toBe('This is a note.');
  });
});