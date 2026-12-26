import { describe, it, expect } from 'vitest';
import { createOpenCodeProject, createSyncStatus } from '../opencode';

describe('createOpenCodeProject', () => {
  it('should create an OpenCodeProject with defaults', () => {
    const proj = createOpenCodeProject({
      id: 'proj-1',
      noteId: '/kb/foo.md',
      sessionId: 'ses-abc',
    });

    expect(proj.id).toBe('proj-1');
    expect(proj.noteId).toBe('/kb/foo.md');
    expect(proj.sessionId).toBe('ses-abc');
    expect(proj.status).toBe('created');
    expect(proj.planPath).toBeUndefined();
    expect(proj.createdAt).toBeTruthy();
  });

  it('should accept an optional planPath', () => {
    const proj = createOpenCodeProject({
      id: 'proj-2',
      noteId: '/kb/bar.md',
      sessionId: 'ses-def',
      planPath: '/plans/bar.md',
    });

    expect(proj.planPath).toBe('/plans/bar.md');
    expect(proj.status).toBe('created');
  });
});

describe('createSyncStatus', () => {
  it('should create a SyncStatus with given values', () => {
    const status = createSyncStatus(50, 'Halfway there');
    expect(status.progress).toBe(50);
    expect(status.message).toBe('Halfway there');
    expect(status.lastSync).toBeTruthy();
  });
});