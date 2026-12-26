import * as fs from 'fs/promises';
import * as path from 'path';
import { ProgressMonitor, MonitorEvent } from './progressMonitor';
import { extractFrontmatter, hasFrontmatter } from '../engine/frontmatter';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Status data written to note frontmatter. */
export interface OpenCodeStatus {
  status: string;
  progress: number;
  lastUpdated: string;
}

// ---------------------------------------------------------------------------
// StatusSync
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 5000;

/**
 * Subscribes to {@link ProgressMonitor} events and writes the current project
 * status into a note's frontmatter as `opencodeStatus`.
 *
 * - Debounces writes to at most one every 5 seconds (configurable).
 * - If the note is open in the editor (locked), queued writes are held until
 *   explicitly applied via {@link applyQueued}.
 */
export class StatusSync {
  private readonly kbRoot: string;
  private readonly debounceMs: number;
  private monitor: ProgressMonitor | null = null;
  private handler: ((event: MonitorEvent) => void) | null = null;

  /** Per-note queued statuses waiting for editor release. */
  private queuedStatuses = new Map<string, OpenCodeStatus>();

  /** Debounce timer per note path. */
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Notes currently marked as locked (open in editor). */
  private lockedNotes = new Set<string>();

  /** Current project status (tracked across events). */
  private currentStatus: { status: string; progress: number } = {
    status: 'unknown',
    progress: 0,
  };

  constructor(kbRoot: string, debounceMs: number = DEBOUNCE_MS) {
    this.kbRoot = kbRoot;
    this.debounceMs = debounceMs;
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Start syncing status from a {@link ProgressMonitor} into `notePath`.
   */
  subscribe(monitor: ProgressMonitor, notePath: string): void {
    this.unsubscribe();
    this.monitor = monitor;

    this.handler = (event: MonitorEvent) => {
      switch (event.type) {
        case 'statusChanged':
          this.currentStatus.status = event.to;
          this.scheduleWrite(notePath);
          break;
        case 'progressUpdated':
          this.currentStatus.progress = event.progress;
          this.currentStatus.status = this.currentStatus.status || 'building';
          this.scheduleWrite(notePath);
          break;
        default:
          break;
      }
    };

    this.scheduleWrite(notePath);
    monitor.onEvent(this.handler);
  }

  unsubscribe(): void {
    this.monitor = null;
    this.handler = null;

    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  dispose(): void {
    this.unsubscribe();
    this.queuedStatuses.clear();
    this.lockedNotes.clear();
  }

  // -------------------------------------------------------------------------
  // Locking (note open in editor)
  // -------------------------------------------------------------------------

  lock(notePath: string): void {
    this.lockedNotes.add(this.resolvePath(notePath));
  }

  async unlock(notePath: string): Promise<void> {
    const resolved = this.resolvePath(notePath);
    this.lockedNotes.delete(resolved);
    await this.applyQueued(resolved);
  }

  async applyQueued(notePath?: string): Promise<void> {
    if (notePath) {
      const resolved = this.resolvePath(notePath);
      const status = this.queuedStatuses.get(resolved);
      if (status) {
        this.queuedStatuses.delete(resolved);
        await this.writeFrontmatter(resolved, status);
      }
    } else {
      for (const [resolved, status] of this.queuedStatuses) {
        await this.writeFrontmatter(resolved, status);
      }
      this.queuedStatuses.clear();
    }
  }

  /**
   * Force an immediate status write to a note (bypasses debounce and lock).
   */
  async forceUpdate(notePath: string): Promise<void> {
    const status: OpenCodeStatus = {
      status: this.currentStatus.status,
      progress: this.currentStatus.progress,
      lastUpdated: new Date().toISOString(),
    };
    await this.writeFrontmatter(this.resolvePath(notePath), status);
  }

  isLocked(notePath: string): boolean {
    return this.lockedNotes.has(this.resolvePath(notePath));
  }

  getCurrentStatus(): { status: string; progress: number } {
    return { ...this.currentStatus };
  }

  getQueuedCount(): number {
    return this.queuedStatuses.size;
  }

  // -------------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------------

  private resolvePath(notePath: string): string {
    if (path.isAbsolute(notePath)) {
      return notePath;
    }
    return path.resolve(this.kbRoot, notePath);
  }

  private scheduleWrite(notePath: string): void {
    const resolved = this.resolvePath(notePath);

    const existing = this.timers.get(resolved);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(async () => {
      this.timers.delete(resolved);
      await this.executeWrite(resolved);
    }, this.debounceMs);

    this.timers.set(resolved, timer);
  }

  private async executeWrite(resolvedPath: string): Promise<void> {
    const status: OpenCodeStatus = {
      status: this.currentStatus.status,
      progress: this.currentStatus.progress,
      lastUpdated: new Date().toISOString(),
    };

    if (this.lockedNotes.has(resolvedPath)) {
      this.queuedStatuses.set(resolvedPath, status);
      return;
    }

    await this.writeFrontmatter(resolvedPath, status);
  }

  private async writeFrontmatter(
    resolvedPath: string,
    status: OpenCodeStatus,
  ): Promise<void> {
    let content: string;
    try {
      content = await fs.readFile(resolvedPath, 'utf-8');
    } catch {
      return;
    }

    const statusStr = `${status.status} (${status.progress}%)`;

    if (hasFrontmatter(content)) {
      const fm = extractFrontmatter(content);
      const fmBlock = content.match(/^---\s*\n[\s\S]*?\n---/);
      if (!fmBlock) return;

      const fmEnd = fmBlock.index! + fmBlock[0].length;
      const body = content.slice(fmEnd);

      const updatedFm: Record<string, unknown> = fm ? { ...fm } : {};
      updatedFm.opencodeStatus = statusStr;

      const newFm = this.serializeFrontmatter(updatedFm);
      await fs.writeFile(resolvedPath, newFm + body, 'utf-8');
    } else {
      const fm: Record<string, unknown> = {
        opencodeStatus: statusStr,
      };
      const newFm = this.serializeFrontmatter(fm);
      await fs.writeFile(resolvedPath, newFm + content, 'utf-8');
    }
  }

  private serializeFrontmatter(fm: Record<string, unknown>): string {
    const lines: string[] = ['---'];

    for (const [key, value] of Object.entries(fm)) {
      if (Array.isArray(value)) {
        if (value.length === 0) {
          lines.push(`${key}: []`);
        } else {
          lines.push(`${key}: [${value.join(', ')}]`);
        }
      } else if (typeof value === 'string') {
        lines.push(`${key}: ${value}`);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        lines.push(`${key}: ${value}`);
      } else if (value === null) {
        lines.push(`${key}: null`);
      }
    }

    lines.push('---');
    return lines.join('\n') + '\n';
  }
}
