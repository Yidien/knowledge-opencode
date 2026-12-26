import { WebviewMessageType, type WebviewMessage } from '../types/webview';

/**
 * Declared global available in VS Code webview JavaScript context.
 */
declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void;
  setState(state: unknown): void;
  getState(): unknown;
};

/**
 * MessageEnvelope: a typed message exchanged with the webview panel.
 * Alias of WebviewMessage for protocol-level clarity.
 */
export type MessageEnvelope = WebviewMessage;

/** Internal handler signature. */
type Handler<T = any> = (payload: T, messageId: string) => void;

let counter = 0;

/**
 * Generate a unique, monotonic message id.
 * Uses a combination of timestamp and incrementing counter for uniqueness
 * without requiring external dependencies.
 */
function generateId(): string {
  return `msg_${Date.now()}_${++counter}`;
}

/**
 * MessageBus: typed publish/subscribe message passing for VS Code
 * extension-host ↔ webview communication.
 *
 * Design:
 * - All messages carry a unique id for correlation
 * - Messages sent while disconnected are queued as "pending"
 * - On reconnect, pending messages are automatically flushed
 * - Handlers are registered by type, not coupled to any component
 * - Response correlation uses onResponse(requestId) for request/response patterns
 */
export class MessageBus {
  private postMessageFn: ((msg: MessageEnvelope) => void) | null;
  private handlers: Map<WebviewMessageType, Handler[]>;
  private responseHandlers: Map<string, Handler>;
  private pendingMessages: MessageEnvelope[];
  private connected: boolean;

  constructor(postMessageFn: (msg: MessageEnvelope) => void) {
    this.postMessageFn = postMessageFn;
    this.handlers = new Map();
    this.responseHandlers = new Map();
    this.pendingMessages = [];
    this.connected = true;
  }

  /**
   * Send a typed message to the webview.
   * Returns the unique message id for correlation.
   * If the bus is disconnected, the message is stored as pending.
   */
  send<T>(type: WebviewMessageType, payload: T): string {
    const id = generateId();
    const envelope: MessageEnvelope = { type, payload, id };

    if (this.connected && this.postMessageFn) {
      this.postMessageFn(envelope);
    } else {
      this.pendingMessages.push(envelope);
    }

    return id;
  }

  /**
   * Register a handler for a specific message type.
   * Multiple handlers can be registered for the same type; all fire on receive.
   */
  onMessage<T>(type: WebviewMessageType, handler: Handler<T>): void {
    const existing = this.handlers.get(type);
    if (existing) {
      existing.push(handler as Handler);
    } else {
      this.handlers.set(type, [handler as Handler]);
    }
  }

  /**
   * Register a one-shot handler for a response correlated to a prior message id.
   * Useful for request/response patterns where the response carries the
   * original message's id.
   */
  onResponse(originalId: string, handler: Handler): void {
    this.responseHandlers.set(originalId, handler);
  }

  /**
   * Process an incoming message (called when a message arrives from the
   * webview or extension host).
   *
   * Dispatch order:
   * 1. Response handler for this message's id (if registered)
   * 2. All type-based handlers for this message's type
   */
  receive(msg: MessageEnvelope): void {
    // Correlated response handler (one-shot, by message id)
    const responseHandler = this.responseHandlers.get(msg.id);
    if (responseHandler) {
      responseHandler(msg.payload, msg.id);
      this.responseHandlers.delete(msg.id);
    }

    // Type-based handlers (all registered for this type)
    const typeHandlers = this.handlers.get(msg.type);
    if (typeHandlers) {
      for (const handler of typeHandlers) {
        handler(msg.payload, msg.id);
      }
    }
  }

  /**
   * Update the connection state.
   * When transitioning to connected, all pending messages are flushed.
   */
  setConnected(connected: boolean): void {
    this.connected = connected;
    if (connected) {
      this.flushPending();
    }
  }

  /** Return a copy of pending messages that haven't been sent yet. */
  getPendingMessages(): MessageEnvelope[] {
    return [...this.pendingMessages];
  }

  /** Clear all pending messages. */
  clearPending(): void {
    this.pendingMessages = [];
  }

  /**
   * Flush all queued pending messages through the postMessage function.
   * Used internally on reconnect.
   */
  private flushPending(): void {
    if (!this.postMessageFn) {
      return;
    }
    const pending = [...this.pendingMessages];
    this.pendingMessages = [];
    for (const msg of pending) {
      this.postMessageFn(msg);
    }
  }

  /**
   * Create a MessageBus for use inside a webview context.
   * Wraps the VS Code acquireVsCodeApi() postMessage.
   */
  static createWebviewBus(): MessageBus {
    // In VS Code webview context, acquireVsCodeApi is a global function
    const vscodeApi =
      typeof acquireVsCodeApi !== 'undefined'
        ? acquireVsCodeApi()
        : null;

    return new MessageBus((msg) => {
      if (vscodeApi) {
        vscodeApi.postMessage(msg);
      }
    });
  }
}