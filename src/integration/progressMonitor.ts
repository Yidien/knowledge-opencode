/**
 * ProgressMonitor — polls .omo/boulder.json for status/progress changes.
 *
 * - Polls every 5s by default (configurable via start(intervalMs))
 * - Emits typed events: statusChanged, progressUpdated, taskCompleted, error
 * - Does NOT crash on missing / malformed boulder.json — emits error event instead
 */

import * as fs from 'fs';
import * as path from 'path';
import { ErrorHandler } from '../utils/errorHandler';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ProjectStatus = 'planning' | 'building' | 'reviewing' | 'done';

export type MonitorEvent =
  | { type: 'statusChanged'; from: string; to: string }
  | {
      type: 'progressUpdated';
      progress: number;
      completed: number;
      total: number;
    }
  | { type: 'taskCompleted'; taskId: string }
  | { type: 'error'; message: string };

// ---------------------------------------------------------------------------
// BoulderJson shape (the fields we care about)
// ---------------------------------------------------------------------------

interface BoulderJson {
  status?: string;
  tasks?: {
    completed: number;
    total: number;
  };
  task_sessions?: Record<
    string,
    { status: string; ended_at?: string; task_key?: string }
  >;
}

// ---------------------------------------------------------------------------
// ProgressMonitor
// ---------------------------------------------------------------------------

const BOULDER_RELATIVE = '.omo/boulder.json';
const DEFAULT_INTERVAL_MS = 5000;

export class ProgressMonitor {
  private readonly boulderPath: string;
  private intervalMs: number;

  private timer: ReturnType<typeof setInterval> | null = null;
  private handlers: Array<(event: MonitorEvent) => void> = [];

  // --- Diff state -----------------------------------------------------------

  private lastStatus: string | null = null;
  private lastCompleted: number = -1;
  private lastTotal: number = -1;
  private trackedCompletedTasks: Set<string> = new Set();

  constructor(projectPath: string) {
    this.boulderPath = path.resolve(projectPath, BOULDER_RELATIVE);
    this.intervalMs = DEFAULT_INTERVAL_MS;
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /** Start polling. Does nothing if already running. */
  start(intervalMs?: number): void {
    if (this.timer) return;
    if (intervalMs !== undefined) {
      this.intervalMs = intervalMs;
    }
    // Fire an immediate check so callers don't wait a full interval
    this._check();
    this.timer = setInterval(() => this._check(), this.intervalMs);
  }

  /** Stop polling and clear the interval. Safe to call multiple times. */
  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  /** Subscribe to monitor events. */
  onEvent(handler: (event: MonitorEvent) => void): void {
    this.handlers.push(handler);
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  /** Get the current status and progress without waiting for the next poll. */
  getCurrentStatus(): { status: string; progress: number } {
    try {
      const raw = fs.readFileSync(this.boulderPath, 'utf-8');
      const data = JSON.parse(raw) as BoulderJson;
      const status = data.status ?? 'unknown';
      const completed = data.tasks?.completed ?? 0;
      const total = data.tasks?.total ?? 0;
      const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
      return { status, progress };
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      return { status: 'error', progress: 0 };
    }
  }

  // -------------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------------

  private _check(): void {
    let raw: string;
    try {
      if (!fs.existsSync(this.boulderPath)) {
        const err = new Error(`boulder.json not found at ${this.boulderPath}`);
        ErrorHandler.logError(ErrorHandler.handle(err));
        this._emit({ type: 'error', message: err.message });
        return;
      }
      raw = fs.readFileSync(this.boulderPath, 'utf-8');
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      this._emit({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    let data: BoulderJson;
    try {
      data = JSON.parse(raw) as BoulderJson;
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      this._emit({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const status: string = data.status ?? 'unknown';
    const completed: number = data.tasks?.completed ?? 0;
    const total: number = data.tasks?.total ?? 0;
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0;

    // --- Status change detection -------------------------------------------
    if (this.lastStatus !== null && status !== this.lastStatus) {
      this._emit({ type: 'statusChanged', from: this.lastStatus, to: status });
    }
    this.lastStatus = status;

    // --- Progress change detection -----------------------------------------
    if (this.lastCompleted !== completed || this.lastTotal !== total) {
      this._emit({ type: 'progressUpdated', progress, completed, total });
    }
    this.lastCompleted = completed;
    this.lastTotal = total;

    // --- Per-task completion detection -------------------------------------
    if (data.task_sessions) {
      for (const [taskKey, task] of Object.entries(data.task_sessions)) {
        const taskId =
          task.task_key ?? taskKey;
        if (
          task.status === 'completed' &&
          !this.trackedCompletedTasks.has(taskId)
        ) {
          this.trackedCompletedTasks.add(taskId);
          this._emit({ type: 'taskCompleted', taskId });
        }
      }
    }
  }

  private _emit(event: MonitorEvent): void {
    for (const handler of this.handlers) {
      handler(event);
    }
  }
}