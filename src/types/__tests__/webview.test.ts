import { describe, it, expect } from 'vitest';
import { WebviewMessageType } from '../webview';
import type { WebviewMessage } from '../webview';

describe('WebviewMessageType', () => {
  it('should have all expected enum values', () => {
    expect(WebviewMessageType.SEND_PROMPT).toBe('SEND_PROMPT');
    expect(WebviewMessageType.STREAM_CHUNK).toBe('STREAM_CHUNK');
    expect(WebviewMessageType.ERROR).toBe('ERROR');
    expect(WebviewMessageType.CONVERSATION_SAVE).toBe('CONVERSATION_SAVE');
  });

  it('should have exactly 10 entries', () => {
    const keys = Object.keys(WebviewMessageType).filter(
      (k) => typeof WebviewMessageType[k as keyof typeof WebviewMessageType] === 'string'
    );
    expect(keys).toHaveLength(10);
  });
});

describe('WebviewMessage type', () => {
  it('should create a valid WebviewMessage', () => {
    const msg: WebviewMessage = {
      type: WebviewMessageType.SEND_PROMPT,
      payload: { text: 'hello' },
      id: 'msg-1',
    };
    expect(msg.type).toBe('SEND_PROMPT');
    expect(msg.payload).toEqual({ text: 'hello' });
    expect(msg.id).toBe('msg-1');
  });
});