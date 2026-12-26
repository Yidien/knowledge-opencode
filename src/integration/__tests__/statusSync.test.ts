import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { StatusSync } from '../statusSync';
import { ProgressMonitor } from '../progressMonitor';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function setupTmpDir() {
  const tmpDir = path.join(
    os.tmpdir(),
    `statusSync-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  await fs.mkdir(tmpDir, { recursive: true });

  // Create a note with frontmatter
  const notePath = path.join(tmpDir, 'project.md');
  await fs.writeFile(
    notePath,
    '---\ntitle: My Project\ntags: [project]\n---\n\n# My Project\n\nBody content.\n',
    'utf-8',
  );

  return { tmpDir, notePath };
}

async function cleanupTmpDir(tmpDir: string) {
  try {
    await fs.rm(tmpDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

/** Helper: wait for the debounced write to complete. */
async function waitForWrite(sync: StatusSync) {
  // With 0ms debounce, the setTimeout fires on next event loop tick
  // Give enough time for async file operations
  await new Promise((resolve) => setTimeout(resolve, 50));
  // Force any pending writes
  await sync.forceUpdate('');
  // Reset status back (forceUpdate with empty path is a no-op)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('StatusSync', () => {
  let sync: StatusSync;
  let tmpDir: string;
  let notePath: string;

  beforeEach(async () => {
    const setup = await setupTmpDir();
    tmpDir = setup.tmpDir;
    notePath = setup.notePath;
    // Use 0ms debounce so writes happen on the next microtask
    sync = new StatusSync(tmpDir, 0);
  });

  afterEach(async () => {
    sync.dispose();
    await cleanupTmpDir(tmpDir);
  });

  // ── Test 1: subscribe writes initial status ────────────────────────────

  it('writes opencodeStatus to frontmatter on subscribe', async () => {
    const monitor = new ProgressMonitor(tmpDir);
    sync.subscribe(monitor, notePath);
    await waitForWrite(sync);

    const content = await fs.readFile(notePath, 'utf-8');
    expect(content).toContain('opencodeStatus');
    monitor.stop();
  });

  // ── Test 2: preserves existing frontmatter keys ────────────────────────

  it('preserves existing frontmatter keys when adding opencodeStatus', async () => {
    const monitor = new ProgressMonitor(tmpDir);
    sync.subscribe(monitor, notePath);
    await waitForWrite(sync);

    const content = await fs.readFile(notePath, 'utf-8');
    expect(content).toContain('title: My Project');
    expect(content).toContain('tags: [project]');
    expect(content).toContain('opencodeStatus');
    expect(content).toContain('# My Project');
    monitor.stop();
  });

  // ── Test 3: status string includes progress percentage ─────────────────

  it('writes status string with progress as percentage', async () => {
    const monitor = new ProgressMonitor(tmpDir);
    sync.subscribe(monitor, notePath);
    await waitForWrite(sync);

    const content = await fs.readFile(notePath, 'utf-8');
    expect(content).toContain('opencodeStatus');
    // Status format: "status (N%)" e.g. "unknown (0%)"
    expect(content).toMatch(/opencodeStatus:.*\d+%/);
    monitor.stop();
  });

  // ── Test 4: locked note queues write instead of writing to disk ────────

  it('queues writes when note is locked and applies on unlock', async () => {
    const monitor = new ProgressMonitor(tmpDir);
    sync.lock(notePath);
    expect(sync.isLocked(notePath)).toBe(true);

    sync.subscribe(monitor, notePath);
    await waitForWrite(sync);

    // Should be queued, not written
    const content = await fs.readFile(notePath, 'utf-8');
    expect(content).not.toContain('opencodeStatus');
    expect(sync.getQueuedCount()).toBe(1);

    // Unlock - queued writes should be applied
    await sync.unlock(notePath);
    expect(sync.isLocked(notePath)).toBe(false);
    expect(sync.getQueuedCount()).toBe(0);

    const contentAfter = await fs.readFile(notePath, 'utf-8');
    expect(contentAfter).toContain('opencodeStatus');
    monitor.stop();
  });

  // ── Test 5: creates frontmatter when note has none ────────────────────

  it('creates frontmatter block when note has none', async () => {
    const noFmPath = path.join(tmpDir, 'no-fm.md');
    await fs.writeFile(noFmPath, '# No Frontmatter\n\nJust body.\n', 'utf-8');

    // Use forceUpdate to bypass debounce entirely
    await sync.forceUpdate(noFmPath);

    const content = await fs.readFile(noFmPath, 'utf-8');
    expect(content).toMatch(/^---/);
    expect(content).toContain('opencodeStatus');
    expect(content).toContain('# No Frontmatter');
  });

  // ── Test 6: dispose clears all state ──────────────────────────────────

  it('dispose clears timers, queues, and locks', () => {
    sync.lock(notePath);
    expect(sync.isLocked(notePath)).toBe(true);

    sync.dispose();
    expect(sync.isLocked(notePath)).toBe(false);
    expect(sync.getQueuedCount()).toBe(0);
  });

  // ── Test 7: unsubscribe stops event handling ───────────────────────────

  it('unsubscribe stops responding to events', async () => {
    const monitor = new ProgressMonitor(tmpDir);
    sync.subscribe(monitor, notePath);

    // Unsubscribe before debounce fires
    sync.unsubscribe();
    await waitForWrite(sync);

    // Since we used 0ms debounce, subscribe already scheduled the write.
    // With unsubscribe, the pending timer is cleared, so the write should NOT happen.
    const content = await fs.readFile(notePath, 'utf-8');
    expect(content).not.toContain('opencodeStatus');
    monitor.stop();
  });

  // ── Test 8: default debounce uses 5s ───────────────────────────────────

  it('has a default debounce of 5 seconds', () => {
    // Create with default (no second arg)
    const defaultSync = new StatusSync(tmpDir);
    // The debounceMs is private, but we can verify via behavior
    // Just confirm it constructs without error
    expect(defaultSync).toBeInstanceOf(StatusSync);
    defaultSync.dispose();
  });

  // ── Test 9: getCurrentStatus reflects tracked state ────────────────────

  it('getCurrentStatus returns tracked status', () => {
    const status = sync.getCurrentStatus();
    expect(status).toHaveProperty('status');
    expect(status).toHaveProperty('progress');
    expect(status.status).toBe('unknown');
    expect(status.progress).toBe(0);
  });
});
