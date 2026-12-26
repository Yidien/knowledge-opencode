/**
 * Tests for ProgressMonitor.
 *
 * All file-system operations are mocked — no real I/O.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ProgressMonitor,
  type MonitorEvent,
} from '../progressMonitor';

// ---------------------------------------------------------------------------
// Mock fs module (vi.mock is hoisted above imports)
// ---------------------------------------------------------------------------

const mockExistsSync = vi.hoisted(() => vi.fn());
const mockReadFileSync = vi.hoisted(() => vi.fn());

vi.mock('fs', () => ({
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
  default: {
    existsSync: mockExistsSync,
    readFileSync: mockReadFileSync,
  },
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ProgressMonitor', () => {
  let monitor: ProgressMonitor;
  let events: MonitorEvent[];

  beforeEach(() => {
    events = [];
    vi.clearAllMocks();

    monitor = new ProgressMonitor('/test/project');
    monitor.onEvent((e) => events.push(e));
  });

  afterEach(() => {
    monitor.stop();
    vi.useRealTimers();
  });

  // -----------------------------------------------------------------------
  // 1. Start polling, detect status change between poll cycles
  // -----------------------------------------------------------------------
  it('detects status change between poll cycles', async () => {
    vi.useFakeTimers();

    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'planning', tasks: { completed: 0, total: 5 } }),
    );

    monitor.start(1000);

    // First poll fires immediately — no previous status, so no statusChanged
    await vi.advanceTimersByTimeAsync(1);
    expect(events.filter((e) => e.type === 'statusChanged')).toHaveLength(0);

    // Change status on second poll
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'building', tasks: { completed: 2, total: 5 } }),
    );
    await vi.advanceTimersByTimeAsync(1000);

    const statusChanges = events.filter((e) => e.type === 'statusChanged');
    expect(statusChanges).toHaveLength(1);
    expect(statusChanges[0]).toEqual({
      type: 'statusChanged',
      from: 'planning',
      to: 'building',
    });
  });

  // -----------------------------------------------------------------------
  // 2. Progress percentage calculated correctly
  // -----------------------------------------------------------------------
  it('calculates progress percentage correctly', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'building', tasks: { completed: 2, total: 5 } }),
    );

    const result = monitor.getCurrentStatus();

    expect(result).toEqual({ status: 'building', progress: 40 });
  });

  // -----------------------------------------------------------------------
  // 3. Status changed event fired on transition
  // -----------------------------------------------------------------------
  it('fires statusChanged event on status transition', async () => {
    vi.useFakeTimers();

    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'planning', tasks: { completed: 0, total: 5 } }),
    );

    monitor.start(1000);
    await vi.advanceTimersByTimeAsync(1);
    events.length = 0; // clear events from first poll

    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'done', tasks: { completed: 5, total: 5 } }),
    );
    await vi.advanceTimersByTimeAsync(1000);

    expect(events).toContainEqual({
      type: 'statusChanged',
      from: 'planning',
      to: 'done',
    });
  });

  // -----------------------------------------------------------------------
  // 4. Missing boulder.json → error event (does not crash)
  // -----------------------------------------------------------------------
  it('emits error event when boulder.json is missing', async () => {
    vi.useFakeTimers();

    mockExistsSync.mockReturnValue(false);

    monitor.start(1000);
    await vi.advanceTimersByTimeAsync(1);

    expect(events.length).toBeGreaterThanOrEqual(1);
    const errorEvents = events.filter((e) => e.type === 'error');
    expect(errorEvents.length).toBeGreaterThanOrEqual(1);
    expect(errorEvents[0].message).toContain('boulder.json not found');
  });

  // -----------------------------------------------------------------------
  // 5. Stop polling clears interval
  // -----------------------------------------------------------------------
  it('stop clears the polling interval', () => {
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');

    monitor.start(1000);
    expect(clearSpy).not.toHaveBeenCalled();

    monitor.stop();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  // -----------------------------------------------------------------------
  // 6. Same status does not produce duplicate statusChanged
  // -----------------------------------------------------------------------
  it('does not emit duplicate statusChanged when status stays same', async () => {
    vi.useFakeTimers();

    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'building', tasks: { completed: 0, total: 5 } }),
    );

    monitor.start(1000);
    await vi.advanceTimersByTimeAsync(1);
    events.length = 0; // clear events from first poll

    // Two more polls, same status (but different progress)
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'building', tasks: { completed: 1, total: 5 } }),
    );
    await vi.advanceTimersByTimeAsync(1000);

    mockReadFileSync.mockReturnValue(
      JSON.stringify({ status: 'building', tasks: { completed: 2, total: 5 } }),
    );
    await vi.advanceTimersByTimeAsync(1000);

    const statusChanges = events.filter((e) => e.type === 'statusChanged');
    expect(statusChanges).toHaveLength(0);
  });
});