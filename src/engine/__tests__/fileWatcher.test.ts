import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  KnowledgeBaseWatcher,
  type FileWatcherEvent,
} from '../fileWatcher';
import * as vscode from 'vscode';

// ---------------------------------------------------------------------------
// Hoisted mock state — vi.mock factories are hoisted above imports.
// We store event-handler references here so tests can simulate watcher events.
// ---------------------------------------------------------------------------

interface HandlerStore {
  create: Array<(uri: { fsPath: string }) => void>;
  change: Array<(uri: { fsPath: string }) => void>;
  delete: Array<(uri: { fsPath: string }) => void>;
}

const mockHandlers = vi.hoisted((): HandlerStore => ({
  create: [],
  change: [],
  delete: [],
}));

vi.mock('vscode', () => {
  const mockWatcher = {
    onDidCreate: vi.fn(
      (
        handler: (...args: unknown[]) => void,
        _thisArg?: unknown,
        disposables?: Array<{ dispose: () => void }>,
      ) => {
        mockHandlers.create.push(handler as (uri: { fsPath: string }) => void);
        const d = { dispose: vi.fn() };
        disposables?.push(d);
        return d;
      },
    ),
    onDidChange: vi.fn(
      (
        handler: (...args: unknown[]) => void,
        _thisArg?: unknown,
        disposables?: Array<{ dispose: () => void }>,
      ) => {
        mockHandlers.change.push(handler as (uri: { fsPath: string }) => void);
        const d = { dispose: vi.fn() };
        disposables?.push(d);
        return d;
      },
    ),
    onDidDelete: vi.fn(
      (
        handler: (...args: unknown[]) => void,
        _thisArg?: unknown,
        disposables?: Array<{ dispose: () => void }>,
      ) => {
        mockHandlers.delete.push(handler as (uri: { fsPath: string }) => void);
        const d = { dispose: vi.fn() };
        disposables?.push(d);
        return d;
      },
    ),
    dispose: vi.fn(),
  };

  return {
    workspace: {
      createFileSystemWatcher: vi.fn(() => mockWatcher),
      fs: {
        stat: vi.fn() as (...args: unknown[]) => Promise<{ size: number }>,
      },
    },
    RelativePattern: class RelativePattern {
      constructor(
        public base: string,
        public pattern: string,
      ) {}
    },
    Uri: {
      file: vi.fn((p: string) => ({ fsPath: p })),
    },
  };
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('KnowledgeBaseWatcher', () => {
  let watcher: KnowledgeBaseWatcher;
  let events: FileWatcherEvent[];

  /** Shorthand for the mock stat function. */
  function statMock(): ReturnType<typeof vi.fn> {
    return vscode.workspace.fs.stat as ReturnType<typeof vi.fn>;
  }

  /** Shorthand for the mock createFileSystemWatcher function. */
  function createFSWMock(): ReturnType<typeof vi.fn> {
    return vscode.workspace
      .createFileSystemWatcher as ReturnType<typeof vi.fn>;
  }

  /** Reset handler arrays for a fresh test. */
  function resetHandlers(): void {
    mockHandlers.create.length = 0;
    mockHandlers.change.length = 0;
    mockHandlers.delete.length = 0;
  }

  beforeEach(() => {
    events = [];
    resetHandlers();
    vi.clearAllMocks();

    watcher = new KnowledgeBaseWatcher('/test/workspace');
    watcher.onEvent((e) => events.push(e));
  });

  afterEach(() => {
    // Shut down the watcher to prevent timer leakage between tests
    watcher.stop();
    vi.useRealTimers();
  });

  // -----------------------------------------------------------------------
  // 1. Start creates FileSystemWatcher with correct pattern
  // -----------------------------------------------------------------------
  it('start creates FileSystemWatcher with RelativePattern **/*.md', () => {
    watcher.start();

    expect(createFSWMock()).toHaveBeenCalledTimes(1);

    const pattern = createFSWMock().mock.calls[0][0];
    expect(pattern).toBeInstanceOf(vscode.RelativePattern);
    expect(pattern.base).toBe('/test/workspace');
    expect(pattern.pattern).toBe('**/*.md');
  });

  // -----------------------------------------------------------------------
  // 2. OnDidCreate fires fileIndexed event
  // -----------------------------------------------------------------------
  it('onDidCreate fires fileIndexed event', async () => {
    statMock().mockResolvedValue({ size: 500 });
    watcher.start();

    const handler = mockHandlers.create[0];
    handler({ fsPath: '/test/workspace/foo.md' });

    await vi.waitFor(() => expect(events.length).toBeGreaterThanOrEqual(1));

    expect(events[0]).toEqual({
      type: 'fileIndexed',
      path: '/test/workspace/foo.md',
    });
    expect(watcher.getKnownFiles()).toEqual(['/test/workspace/foo.md']);
  });

  // -----------------------------------------------------------------------
  // 3. OnDidChange fires fileIndexed event
  // -----------------------------------------------------------------------
  it('onDidChange fires fileIndexed event', async () => {
    statMock().mockResolvedValue({ size: 500 });
    watcher.start();

    const handler = mockHandlers.change[0];
    handler({ fsPath: '/test/workspace/bar.md' });

    await vi.waitFor(() =>
      expect(events.some((e) => e.type === 'fileIndexed')).toBe(true),
    );

    const fileIndexed = events.find((e) => e.type === 'fileIndexed');
    expect(fileIndexed).toEqual({
      type: 'fileIndexed',
      path: '/test/workspace/bar.md',
    });
  });

  // -----------------------------------------------------------------------
  // 4. OnDidDelete fires fileRemoved event
  // -----------------------------------------------------------------------
  it('onDidDelete fires fileRemoved event', () => {
    watcher.start();

    const handler = mockHandlers.delete[0];
    handler({ fsPath: '/test/workspace/gone.md' });

    expect(events[0]).toEqual({
      type: 'fileRemoved',
      path: '/test/workspace/gone.md',
    });
    expect(watcher.getKnownFiles()).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 5. Debounce: rapid changes on same file produce single event
  // -----------------------------------------------------------------------
  it('debounces rapid create+change to the same file', async () => {
    vi.useFakeTimers();
    statMock().mockResolvedValue({ size: 500 });
    watcher.start();

    const createHandler = mockHandlers.create[0];
    const changeHandler = mockHandlers.change[0];

    // Fire create then change for the same file (within debounce window)
    createHandler({ fsPath: '/test/workspace/debounced.md' });
    changeHandler({ fsPath: '/test/workspace/debounced.md' });

    // Advance past debounce timer (300ms) — fires _processFile
    await vi.advanceTimersByTimeAsync(300);
    // Advance past batch-end timer (300ms) — fires indexComplete
    await vi.advanceTimersByTimeAsync(300);

    const indexed = events.filter((e) => e.type === 'fileIndexed');
    expect(indexed).toHaveLength(1);
    expect(indexed[0]).toEqual({
      type: 'fileIndexed',
      path: '/test/workspace/debounced.md',
    });
  });

  // -----------------------------------------------------------------------
  // 6. Large files (>1MB) are skipped with warning
  // -----------------------------------------------------------------------
  it('skips files larger than 1MB and logs a warning', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    statMock().mockResolvedValue({ size: 2_000_000 }); // ~1.9 MB
    watcher.start();

    const handler = mockHandlers.create[0];
    handler({ fsPath: '/test/workspace/huge.md' });

    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalled());

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Skipping large file'),
    );

    const indexed = events.filter((e) => e.type === 'fileIndexed');
    expect(indexed).toHaveLength(0);
    expect(watcher.getKnownFiles()).toEqual([]);

    warnSpy.mockRestore();
  });

  // -----------------------------------------------------------------------
  // 7. ReindexAll re-emits fileIndexed for all known files
  // -----------------------------------------------------------------------
  it('reindexAll emits fileIndexed for each known file and indexComplete', async () => {
    statMock().mockResolvedValue({ size: 500 });
    watcher.start();

    const createHandler = mockHandlers.create[0];
    createHandler({ fsPath: '/test/workspace/a.md' });
    createHandler({ fsPath: '/test/workspace/b.md' });

    await vi.waitFor(() => expect(watcher.getKnownFiles()).toHaveLength(2));

    events.length = 0;

    await watcher.reindexAll();

    expect(events).toHaveLength(3);
    expect(events[0]).toEqual({
      type: 'fileIndexed',
      path: '/test/workspace/a.md',
    });
    expect(events[1]).toEqual({
      type: 'fileIndexed',
      path: '/test/workspace/b.md',
    });
    expect(events[2]).toEqual({ type: 'indexComplete', files: 2 });
  });

  // -----------------------------------------------------------------------
  // 8. Stop disposes all watchers
  // -----------------------------------------------------------------------
  it('stop disposes the FileSystemWatcher', () => {
    watcher.start();

    // Retrieve the watcher the mock factory created
    const createResult = createFSWMock().mock.results[0];
    const mockWatcher = createResult.value;

    expect(mockWatcher.dispose).not.toHaveBeenCalled();

    watcher.stop();

    expect(mockWatcher.dispose).toHaveBeenCalledTimes(1);
  });

  // -----------------------------------------------------------------------
  // 9. start() is idempotent
  // -----------------------------------------------------------------------
  it('calling start twice does not create a second watcher', () => {
    watcher.start();
    watcher.start();

    expect(createFSWMock()).toHaveBeenCalledTimes(1);
  });
});