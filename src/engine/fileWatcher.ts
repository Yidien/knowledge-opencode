/**
 * KnowledgeBaseWatcher — watches md files via VS Code's FileSystemWatcher API.
 *
 * - Debounces rapid changes to the same file (default 300 ms)
 * - Skips files larger than 1 MB
 * - Emits typed events: fileIndexed, fileRemoved, indexComplete
 * - All subscriptions are tracked for clean disposal on stop()
 */

import * as vscode from 'vscode';
import { ErrorHandler } from '../utils/errorHandler';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type FileWatcherEvent =
  | { type: 'fileIndexed'; path: string }
  | { type: 'fileRemoved'; path: string }
  | { type: 'indexComplete'; files: number };

export interface FileWatcherOptions {
  /** Maximum file size in bytes (default: 1 048 576 = 1 MB). */
  maxFileSize?: number;
  /** Debounce interval in milliseconds (default: 300). */
  debounceMs?: number;
}

// ---------------------------------------------------------------------------
// KnowledgeBaseWatcher
// ---------------------------------------------------------------------------

export class KnowledgeBaseWatcher {
  private readonly workspaceRoot: string;
  private readonly maxFileSize: number;
  private readonly debounceMs: number;

  private _watcher: vscode.FileSystemWatcher | null = null;
  private _disposables: vscode.Disposable[] = [];
  private _handlers: Array<(event: FileWatcherEvent) => void> = [];
  private _knownFiles: Set<string> = new Set();
  private _timers: Map<string, NodeJS.Timeout> = new Map();
  private _batchEndTimer: ReturnType<typeof setTimeout> | null = null;
  private _pendingBatch: Set<string> = new Set();

  constructor(workspaceRoot: string, options?: FileWatcherOptions) {
    this.workspaceRoot = workspaceRoot;
    this.maxFileSize = options?.maxFileSize ?? 1_048_576;
    this.debounceMs = options?.debounceMs ?? 300;
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  /** Start watching md files in the workspace root. */
  start(): void {
    if (this._watcher) return;

    const pattern = new vscode.RelativePattern(this.workspaceRoot, '**/*.md');
    this._watcher = vscode.workspace.createFileSystemWatcher(pattern);

    this._watcher.onDidCreate(
      (uri) => this._debounceFile(uri.fsPath),
      undefined,
      this._disposables,
    );
    this._watcher.onDidChange(
      (uri) => this._debounceFile(uri.fsPath),
      undefined,
      this._disposables,
    );
    this._watcher.onDidDelete(
      (uri) => this._handleDelete(uri.fsPath),
      undefined,
      this._disposables,
    );

    this._disposables.push(this._watcher);
  }

  /** Stop watching and dispose all subscriptions. */
  stop(): void {
    for (const timer of this._timers.values()) {
      clearTimeout(timer);
    }
    this._timers.clear();

    if (this._batchEndTimer !== null) {
      clearTimeout(this._batchEndTimer);
      this._batchEndTimer = null;
    }

    for (const disposable of this._disposables) {
      disposable.dispose();
    }
    this._disposables = [];
    this._watcher = null;
  }

  // -----------------------------------------------------------------------
  // Events
  // -----------------------------------------------------------------------

  /** Subscribe to file-watcher events. */
  onEvent(handler: (event: FileWatcherEvent) => void): void {
    this._handlers.push(handler);
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  /** Get the list of known `.md` files. */
  getKnownFiles(): string[] {
    return Array.from(this._knownFiles);
  }

  // -----------------------------------------------------------------------
  // Manual re-index
  // -----------------------------------------------------------------------

  /** Force re-emit `fileIndexed` for every known file, then `indexComplete`. */
  async reindexAll(): Promise<void> {
    const files = Array.from(this._knownFiles);
    for (const filePath of files) {
      this._emit({ type: 'fileIndexed', path: filePath });
    }
    this._emit({ type: 'indexComplete', files: files.length });
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  private _debounceFile(filePath: string): void {
    const existing = this._timers.get(filePath);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      this._timers.delete(filePath);
      this._processFile(filePath);
    }, this.debounceMs);
    this._timers.set(filePath, timer);
  }

  private async _processFile(filePath: string): Promise<void> {
    try {
      const uri = vscode.Uri.file(filePath);
      const stat = await vscode.workspace.fs.stat(uri);

      if (stat.size > this.maxFileSize) {
        console.warn(
          `[KnowledgeBaseWatcher] Skipping large file (${stat.size} bytes): ${filePath}`,
        );
        return;
      }

      this._knownFiles.add(filePath);
      this._pendingBatch.add(filePath);
      this._emit({ type: 'fileIndexed', path: filePath });
      this._scheduleBatchEnd();
    } catch (err) {
      // File may have been deleted before stat completed
      ErrorHandler.logError(ErrorHandler.handle(err));
      this._knownFiles.delete(filePath);
    }
  }

  private _handleDelete(filePath: string): void {
    this._knownFiles.delete(filePath);
    this._pendingBatch.add(filePath);
    this._emit({ type: 'fileRemoved', path: filePath });
    this._scheduleBatchEnd();
  }

  private _scheduleBatchEnd(): void {
    if (this._batchEndTimer !== null) {
      clearTimeout(this._batchEndTimer);
    }
    this._batchEndTimer = setTimeout(() => {
      const count = this._pendingBatch.size;
      this._pendingBatch.clear();
      this._batchEndTimer = null;
      this._emit({ type: 'indexComplete', files: count });
    }, this.debounceMs);
  }

  private _emit(event: FileWatcherEvent): void {
    for (const handler of this._handlers) {
      handler(event);
    }
  }
}