import { describe, it, expect, vi } from 'vitest';
import { MessageBus } from '../messageBus';
import type { MessageEnvelope } from '../messageBus';
import { WebviewMessageType } from '../../types/webview';

describe('MessageBus', () => {
  /** Helper to create a bus with a mocked postMessage function. */
  function createBus(): { bus: MessageBus; postMessage: ReturnType<typeof vi.fn> } {
    const postMessage = vi.fn();
    const bus = new MessageBus(postMessage);
    return { bus, postMessage };
  }

  // ── Test 1: Host sends message to webview via postMessage ──
  it('sends a message via the postMessage function', () => {
    const { bus, postMessage } = createBus();

    bus.send(WebviewMessageType.SYNC_STATUS, { synced: true });

    expect(postMessage).toHaveBeenCalledTimes(1);
    const sent = postMessage.mock.calls[0][0] as MessageEnvelope;
    expect(sent.type).toBe(WebviewMessageType.SYNC_STATUS);
    expect(sent.payload).toEqual({ synced: true });
  });

  // ── Test 2: Webview receives message and handler fires ──
  it('fires registered handler when a message is received', () => {
    const { bus } = createBus();
    const handler = vi.fn();

    bus.onMessage(WebviewMessageType.SEARCH_RESULTS, handler);
    bus.receive({
      type: WebviewMessageType.SEARCH_RESULTS,
      payload: ['result1'],
      id: 'test-1',
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(['result1'], 'test-1');
  });

  // ── Test 3: Message carries correct type, payload, and unique id ──
  it('generates unique ids and preserves type and payload on sent messages', () => {
    const { bus, postMessage } = createBus();

    const id1 = bus.send(WebviewMessageType.NAVIGATE, { route: '/notes' });
    const id2 = bus.send(WebviewMessageType.NAVIGATE, { route: '/chat' });

    // Both calls happened
    expect(postMessage).toHaveBeenCalledTimes(2);

    const msg1 = postMessage.mock.calls[0][0] as MessageEnvelope;
    const msg2 = postMessage.mock.calls[1][0] as MessageEnvelope;

    // Payloads preserved
    expect(msg1.payload).toEqual({ route: '/notes' });
    expect(msg2.payload).toEqual({ route: '/chat' });

    // Types match
    expect(msg1.type).toBe(WebviewMessageType.NAVIGATE);
    expect(msg2.type).toBe(WebviewMessageType.NAVIGATE);

    // IDs are unique
    expect(msg1.id).toBeTruthy();
    expect(msg2.id).toBeTruthy();
    expect(msg1.id).not.toBe(msg2.id);
  });

  // ── Test 4: Multiple handlers can register for same type (all fire) ──
  it('fires all handlers registered for the same message type', () => {
    const { bus } = createBus();
    const handler1 = vi.fn();
    const handler2 = vi.fn();

    bus.onMessage(WebviewMessageType.ERROR, handler1);
    bus.onMessage(WebviewMessageType.ERROR, handler2);

    bus.receive({
      type: WebviewMessageType.ERROR,
      payload: 'something broke',
      id: 'err-1',
    });

    expect(handler1).toHaveBeenCalledTimes(1);
    expect(handler1).toHaveBeenCalledWith('something broke', 'err-1');
    expect(handler2).toHaveBeenCalledTimes(1);
    expect(handler2).toHaveBeenCalledWith('something broke', 'err-1');
  });

  // ── Test 5: Response correlation: matching response to request id ──
  it('correlates a response to the original request id', () => {
    const { bus } = createBus();
    const responseHandler = vi.fn();

    // Simulate: we sent a message with id 'req-1' and want to handle its response
    bus.onResponse('req-1', responseHandler);

    // The response comes back with the same id 'req-1'
    bus.receive({
      type: WebviewMessageType.SEARCH_RESULTS,
      payload: { items: ['doc'] },
      id: 'req-1',
    });

    expect(responseHandler).toHaveBeenCalledTimes(1);
    expect(responseHandler).toHaveBeenCalledWith({ items: ['doc'] }, 'req-1');
  });

  // ── Test 6: Pending messages are stored when no webview connected ──
  it('stores pending messages when disconnected', () => {
    const { bus } = createBus();

    bus.setConnected(false);
    bus.send(WebviewMessageType.SEND_PROMPT, { text: 'hello' });
    bus.send(WebviewMessageType.SEARCH_QUERY, { term: 'test' });

    const pending = bus.getPendingMessages();
    expect(pending).toHaveLength(2);
    expect(pending[0].type).toBe(WebviewMessageType.SEND_PROMPT);
    expect(pending[0].payload).toEqual({ text: 'hello' });
    expect(pending[1].type).toBe(WebviewMessageType.SEARCH_QUERY);
    expect(pending[1].payload).toEqual({ term: 'test' });
  });

  // ── Test 7: Pending messages are re-sent on reconnect ──
  it('re-sends pending messages when reconnected', () => {
    const { bus, postMessage } = createBus();

    // Disconnect and queue messages
    bus.setConnected(false);
    bus.send(WebviewMessageType.BACKLINK_DATA, { links: ['a'] });
    bus.send(WebviewMessageType.SYNC_STATUS, { synced: false });

    // No messages sent yet (since postMessage is the original fn)
    // After setConnected(true):
    bus.setConnected(true);

    // Both pending messages should have been flushed
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage.mock.calls[0][0].type).toBe(WebviewMessageType.BACKLINK_DATA);
    expect(postMessage.mock.calls[1][0].type).toBe(WebviewMessageType.SYNC_STATUS);

    // Pending queue is now empty
    expect(bus.getPendingMessages()).toHaveLength(0);
  });

  // ── Test 8: Clear pending removes all stored messages ──
  it('clears all pending messages', () => {
    const { bus } = createBus();

    bus.setConnected(false);
    bus.send(WebviewMessageType.ERROR, 'err1');
    bus.send(WebviewMessageType.ERROR, 'err2');

    expect(bus.getPendingMessages()).toHaveLength(2);

    bus.clearPending();

    expect(bus.getPendingMessages()).toHaveLength(0);
  });
});
