/**
 * Tests for OpenCodeClient.
 *
 * All tests mock fetch() globally — no real server needed.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { OpenCodeClient } from '../client';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create a mock `Response`-like object that vitest/fetch tests can consume.
 */
function mockResponse(
  body: unknown,
  init?: Partial<Response>,
): Response {
  const json = vi.fn().mockResolvedValue(body);
  return {
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json,
    body: null,
    headers: new Headers(),
    redirected: false,
    statusText: init?.statusText ?? 'OK',
    type: 'basic' as const,
    url: '',
    clone: vi.fn(),
    arrayBuffer: vi.fn(),
    blob: vi.fn(),
    formData: vi.fn(),
    text: vi.fn(),
  } as unknown as Response;
}

/**
 * Create a mock `Response` that includes a readable body stream (for SSE).
 */
function mockStreamResponse(
  chunks: string[],         // Each chunk is raw bytes fed to the reader
  init?: Partial<Response>,
): Response {
  let index = 0;
  const reader: ReadableStreamDefaultReader<Uint8Array> = {
    read: vi.fn().mockImplementation(async () => {
      if (index < chunks.length) {
        const value = new TextEncoder().encode(chunks[index]);
        index++;
        return { done: false, value };
      }
      return { done: true, value: undefined as unknown as Uint8Array };
    }),
    cancel: vi.fn(),
    releaseLock: vi.fn(),
    closed: Promise.resolve(undefined),
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;

  const body = {
    getReader: vi.fn(() => reader),
  } as unknown as ReadableStream<Uint8Array>;

  return {
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json: vi.fn(),
    body,
    headers: new Headers(),
    redirected: false,
    statusText: init?.statusText ?? 'OK',
    type: 'basic' as const,
    url: '',
    clone: vi.fn(),
    arrayBuffer: vi.fn(),
    blob: vi.fn(),
    formData: vi.fn(),
    text: vi.fn(),
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('OpenCodeClient', () => {
  let client: OpenCodeClient;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    client = new OpenCodeClient('http://localhost:4096');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // -----------------------------------------------------------------------
  // 1. healthCheck – server responds
  // -----------------------------------------------------------------------

  it('healthCheck returns ok=true when server responds', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ ok: true, version: '0.1.0' }),
    );

    const result = await client.healthCheck();

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/global/health',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result).toEqual({ ok: true, version: '0.1.0' });
  });

  // -----------------------------------------------------------------------
  // 2. healthCheck – server refuses
  // -----------------------------------------------------------------------

  it('healthCheck returns ok=false when connection refused', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const result = await client.healthCheck();

    expect(result).toEqual({ ok: false });
  });

  it('healthCheck returns ok=false when server returns error status', async () => {
    mockFetch.mockResolvedValue(mockResponse(null, { ok: false, status: 503 }));

    const result = await client.healthCheck();

    expect(result).toEqual({ ok: false });
  });

  // -----------------------------------------------------------------------
  // 3. createSession – sends POST to correct endpoint
  // -----------------------------------------------------------------------

  it('createSession sends POST to /session without title', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ id: 'ses_001', title: '' }),
    );

    await client.createSession();

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/session',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
  });

  it('createSession sends POST to /session with title', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ id: 'ses_002', title: 'My Session' }),
    );

    await client.createSession('My Session');

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/session',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'My Session' }),
      }),
    );
  });

  // -----------------------------------------------------------------------
  // 4. createSession – returns session with id
  // -----------------------------------------------------------------------

  it('createSession returns session with id and title', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ id: 'ses_003', title: 'Test' }),
    );

    const result = await client.createSession('Test');

    expect(result).toEqual({ id: 'ses_003', title: 'Test' });
  });

  it('createSession returns empty id on connection error', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const result = await client.createSession('Fail');

    expect(result).toEqual({ id: '', title: '' });
  });

  // -----------------------------------------------------------------------
  // 5. sendPrompt – sends message to session endpoint
  // -----------------------------------------------------------------------

  it('sendPrompt sends POST to /session/:id/message', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ message: 'Hello back' }),
    );

    await client.sendPrompt('ses_001', 'Hello');

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/session/ses_001/message',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parts: [{ type: 'text', text: 'Hello' }],
        }),
      }),
    );
  });

  // -----------------------------------------------------------------------
  // 6. sendPrompt – returns response message
  // -----------------------------------------------------------------------

  it('sendPrompt returns response message and sessionId', async () => {
    mockFetch.mockResolvedValue(
      mockResponse({ message: 'Echo: Hello' }),
    );

    const result = await client.sendPrompt('ses_001', 'Hello');

    expect(result).toEqual({ message: 'Echo: Hello', sessionId: 'ses_001' });
  });

  it('sendPrompt returns empty message and error on connection refused', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const result = await client.sendPrompt('ses_001', 'Hello');

    expect(result).toEqual({
      message: '',
      sessionId: 'ses_001',
      error: 'CONNECTION_REFUSED',
    });
  });

  // -----------------------------------------------------------------------
  // 7. abortSession – sends abort request
  // -----------------------------------------------------------------------

  it('abortSession sends POST to /session/:id/abort', async () => {
    mockFetch.mockResolvedValue(mockResponse(null));

    await client.abortSession('ses_001');

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/session/ses_001/abort',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('abortSession does not throw on connection error', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    await expect(client.abortSession('ses_001')).resolves.toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // 8. listSessions – returns session array
  // -----------------------------------------------------------------------

  it('listSessions returns session array from server', async () => {
    const sessions = [
      { id: 'ses_001', title: 'Session 1', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'ses_002', title: 'Session 2', createdAt: '2026-01-02T00:00:00Z' },
    ];
    mockFetch.mockResolvedValue(mockResponse(sessions));

    const result = await client.listSessions();

    expect(mockFetch).toHaveBeenCalledWith('http://localhost:4096/session');
    expect(result).toEqual(sessions);
    expect(result).toHaveLength(2);
  });

  it('listSessions returns empty array on connection error', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const result = await client.listSessions();

    expect(result).toEqual([]);
  });

  it('listSessions returns empty array on non-ok response', async () => {
    mockFetch.mockResolvedValue(mockResponse(null, { ok: false, status: 500 }));

    const result = await client.listSessions();

    expect(result).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 9. connection refused handled gracefully
  // -----------------------------------------------------------------------

  it('all methods handle connection refused without throwing', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    // Methods that can fail should all handle gracefully
    const health = await client.healthCheck();
    expect(health).toEqual({ ok: false });

    const session = await client.createSession();
    expect(session).toEqual({ id: '', title: '' });

    const prompt = await client.sendPrompt('ses_001', 'hi');
    expect(prompt.error).toBe('CONNECTION_REFUSED');

    const list = await client.listSessions();
    expect(list).toEqual([]);

    const status = await client.getProjectStatus('/some/project');
    expect(status.error).toBe('CONNECTION_REFUSED');

    await expect(client.abortSession('ses_001')).resolves.toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // 10. client uses configurable base URL
  // -----------------------------------------------------------------------

  it('uses custom base URL when configured', async () => {
    const customClient = new OpenCodeClient('http://example.com:9999');
    mockFetch.mockResolvedValue(mockResponse({ ok: true }));

    await customClient.healthCheck();

    expect(mockFetch).toHaveBeenCalledWith(
      'http://example.com:9999/global/health',
      expect.any(Object),
    );
  });

  it('strips trailing slashes from base URL', async () => {
    const clientWithSlash = new OpenCodeClient('http://localhost:4096///');
    mockFetch.mockResolvedValue(mockResponse({ ok: true }));

    await clientWithSlash.healthCheck();

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/global/health',
      expect.any(Object),
    );
  });

  // -----------------------------------------------------------------------
  // 11. getProjectStatus
  // -----------------------------------------------------------------------

  it('getProjectStatus returns project status from server', async () => {
    const statusBody = {
      status: 'active',
      progress: 0.75,
      tasks: { completed: 3, total: 4 },
    };
    mockFetch.mockResolvedValue(mockResponse(statusBody));

    const result = await client.getProjectStatus('/home/user/project');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:4096/project/${encodeURIComponent('/home/user/project')}/status`,
    );
    expect(result).toEqual(statusBody);
  });

  it('getProjectStatus returns error object on connection refused', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const result = await client.getProjectStatus('/some/path');

    expect(result).toEqual({
      status: 'error',
      progress: 0,
      tasks: { completed: 0, total: 0 },
      error: 'CONNECTION_REFUSED',
    });
  });

  // -----------------------------------------------------------------------
  // 12. streamResponse – SSE streaming
  // -----------------------------------------------------------------------

  it('streamResponse yields SSE delta chunks and stops on done', async () => {
    // Two fetch calls: first POST (send prompt), then GET (SSE stream)
    const postResponse = mockResponse({ id: 'ses_001' });
    const sseChunks = [
      'data: {"type":"delta","content":"Hello"}\n\n',
      'data: {"type":"delta","content":" world"}\n\n',
      'data: {"type":"done","content":"Hello world"}\n\n',
    ];
    const eventResponse = mockStreamResponse(sseChunks);

    mockFetch
      .mockResolvedValueOnce(postResponse)   // POST message
      .mockResolvedValueOnce(eventResponse); // GET event stream

    const chunks: string[] = [];
    for await (const chunk of client.streamResponse('ses_001', 'Hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Hello', ' world', 'Hello world']);
  });

  it('streamResponse yields [CONNECTION_REFUSED] when POST fails', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    const chunks: string[] = [];
    for await (const chunk of client.streamResponse('ses_001', 'Hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['[CONNECTION_REFUSED]']);
  });

  it('streamResponse yields [ERROR] when event stream returns non-ok', async () => {
    const postResponse = mockResponse({ id: 'ses_001' });
    const eventResponse = mockStreamResponse([], { ok: false, status: 500 });

    mockFetch
      .mockResolvedValueOnce(postResponse)
      .mockResolvedValueOnce(eventResponse);

    const chunks: string[] = [];
    for await (const chunk of client.streamResponse('ses_001', 'Hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['[ERROR 500]']);
  });

  it('streamResponse encodes sessionId in URL path', async () => {
    const postResponse = mockResponse({ id: 'ses_001' });
    const eventResponse = mockStreamResponse([
      'data: {"type":"done","content":"x"}\n\n',
    ]);

    mockFetch
      .mockResolvedValueOnce(postResponse)
      .mockResolvedValueOnce(eventResponse);

    const chunks: string[] = [];
    for await (const chunk of client.streamResponse('s e s', 'Hi')) {
      chunks.push(chunk);
    }

    // sessionId with spaces should be encoded
    expect(mockFetch.mock.calls[0][0]).toContain('/session/s%20e%20s/message');
    expect(mockFetch.mock.calls[1][0]).toContain('/session/s%20e%20s/event');
  });

  // -----------------------------------------------------------------------
  // 13. default base URL
  // -----------------------------------------------------------------------

  it('uses default base URL http://localhost:4096 when none provided', () => {
    const defaultClient = new OpenCodeClient();
    // We can test the default by checking the URL used in a request
    mockFetch.mockResolvedValue(mockResponse({ ok: true }));
    defaultClient.healthCheck();
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:4096/global/health',
      expect.any(Object),
    );
  });
});