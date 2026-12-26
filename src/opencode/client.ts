/**
 * OpenCode HTTP API client for Knowledge+OpenCode VS Code extension.
 *
 * Connects to the OpenCode server (opencode serve) at a configurable base URL.
 * All methods return typed responses — never throw raw errors.
 */

import { ErrorHandler } from '../utils/errorHandler';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HealthResponse {
  healthy: boolean;
  version?: string;
}

export interface SessionResponse {
  id: string;
  title: string;
}

export interface SendPromptResponse {
  message: string;
  sessionId: string;
  error?: string;
}

export interface SessionInfo {
  id: string;
  title: string;
  createdAt: string;
}

export interface ProjectStatusResponse {
  status: string;
  progress: number;
  tasks: {
    completed: number;
    total: number;
  };
  error?: string;
}

/** SSE event parsed from the event stream. */
interface SseEvent {
  type?: string;
  content?: string;
  text?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class OpenCodeClient {
  private baseUrl: string;

  /**
   * @param baseUrl OpenCode server URL (default: http://localhost:4096)
   */
  constructor(baseUrl: string = 'http://localhost:4096') {
    // Strip trailing slashes so URL concatenation is clean
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  // -----------------------------------------------------------------------
  // Health check
  // -----------------------------------------------------------------------

  /**
   * Check whether the OpenCode server is reachable.
   * GET /global/health
   */
  async healthCheck(): Promise<HealthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/global/health`, {
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return (await res.json()) as HealthResponse;
    } catch {
      // Try fallback: just see if the server is reachable
    }

    // Fallback: try the root URL
    try {
      const res = await fetch(this.baseUrl, {
        signal: AbortSignal.timeout(3000),
      });
      // Any response means server is reachable (even 404)
      return { healthy: true };
    } catch {
      return { healthy: false };
    }
  }

  // -----------------------------------------------------------------------
  // Sessions
  // -----------------------------------------------------------------------

  /**
   * Create a new session.
   * POST /session
   */
  async createSession(title?: string): Promise<SessionResponse> {
    try {
      const body: Record<string, string> = {};
      if (title) body.title = title;
      const res = await fetch(`${this.baseUrl}/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return (await res.json()) as SessionResponse;
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      return { id: '', title: '' };
    }
  }

  /**
   * Send a text prompt to an existing session and receive the full response.
   * POST /session/:id/message
   */
  async sendPrompt(
    sessionId: string,
    text: string,
  ): Promise<SendPromptResponse> {
    try {
      const res = await fetch(
        `${this.baseUrl}/session/${encodeURIComponent(sessionId)}/message`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            parts: [{ type: 'text', text }],
          }),
        },
      );
      const data = (await res.json()) as { message?: string };
      return { message: data.message ?? '', sessionId };
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      return { message: '', sessionId, error: 'CONNECTION_REFUSED' };
    }
  }

  /**
   * Send a prompt and stream the response via Server-Sent Events.
   *
   * Flow:
   *  1. POST the message to /session/:id/message
   *  2. Connect to GET /session/:id/event and yield SSE data chunks
   *
   * Yields strings from SSE `data:` lines (JSON-parsed content or raw text).
   */
  async *streamResponse(
    sessionId: string,
    text: string,
  ): AsyncGenerator<string> {
    // Step 1 – send the prompt
    let messageRes: Response;
    try {
      messageRes = await fetch(
        `${this.baseUrl}/session/${encodeURIComponent(sessionId)}/message`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            parts: [{ type: 'text', text }],
          }),
        },
      );
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      yield '[CONNECTION_REFUSED]';
      return;
    }
    if (!messageRes.ok) {
      yield `[ERROR ${messageRes.status}]`;
      return;
    }

    // Step 2 – connect to the SSE event stream
    let eventRes: Response;
    try {
      eventRes = await fetch(
        `${this.baseUrl}/session/${encodeURIComponent(sessionId)}/event`,
      );
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      yield '[CONNECTION_REFUSED]';
      return;
    }
    if (!eventRes.ok || !eventRes.body) {
      yield `[ERROR ${eventRes.status}]`;
      return;
    }

    // Step 3 – read the stream chunk by chunk
    const reader = eventRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        // Keep the last (possibly incomplete) line in the buffer
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();

          // Standard SSE: `data: <json>`  or  `event: <type>`
          if (trimmed.startsWith('data: ')) {
            const raw = trimmed.slice(6);
            try {
              const event = JSON.parse(raw) as SseEvent;

              // Yield content-based fields
              if (event.type === 'done') {
                if (event.content || event.text) {
                  yield event.content || event.text || '';
                }
                return;
              }

              yield event.content ?? event.text ?? raw;
            } catch {
              // Not JSON — yield the raw data string
              yield raw;
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * Abort / cancel a running session.
   * POST /session/:id/abort
   */
  async abortSession(sessionId: string): Promise<void> {
    try {
      await fetch(
        `${this.baseUrl}/session/${encodeURIComponent(sessionId)}/abort`,
        { method: 'POST' },
      );
    } catch {
      // Silently ignore – abort is best-effort
    }
  }

  /**
   * List all sessions.
   * GET /session
   */
  async listSessions(): Promise<SessionInfo[]> {
    try {
      const res = await fetch(`${this.baseUrl}/session`);
      if (!res.ok) return [];
      return (await res.json()) as SessionInfo[];
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      return [];
    }
  }

  // -----------------------------------------------------------------------
  // Project
  // -----------------------------------------------------------------------

  /**
   * Get the status of an OpenCode project (reads boulder.json).
   * GET /project/:path/status
   */
  async getProjectStatus(
    projectPath: string,
  ): Promise<ProjectStatusResponse> {
    try {
      const encoded = encodeURIComponent(projectPath);
      const res = await fetch(`${this.baseUrl}/project/${encoded}/status`);
      if (!res.ok) {
        return {
          status: 'error',
          progress: 0,
          tasks: { completed: 0, total: 0 },
          error: `HTTP ${res.status}`,
        };
      }
      return (await res.json()) as ProjectStatusResponse;
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      return {
        status: 'error',
        progress: 0,
        tasks: { completed: 0, total: 0 },
        error: 'CONNECTION_REFUSED',
      };
    }
  }
}
