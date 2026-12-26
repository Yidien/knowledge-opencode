import { describe, it, expect, vi, beforeEach } from 'vitest';
import simpleGit from 'simple-git';

// Mock simple-git
vi.mock('simple-git', () => {
  const mockLog = vi.fn();
  const mockDiffSummary = vi.fn();

  const mockGit = {
    log: mockLog,
    diffSummary: mockDiffSummary,
  };

  const factory = vi.fn(() => mockGit) as any;
  factory.__mockGit = mockGit;
  factory.__mockLog = mockLog;
  factory.__mockDiffSummary = mockDiffSummary;
  return { default: factory };
});

import { getRecentChanges, getDiff } from '../changeTracker';

describe('changeTracker', () => {
  const fakeProjectPath = '/fake/project';
  const mockFactory = vi.mocked(simpleGit) as any;
  const mockLog = mockFactory.__mockLog;
  const mockDiffSummary = mockFactory.__mockDiffSummary;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getRecentChanges', () => {
    it('should return parsed commits from git log', async () => {
      mockLog.mockResolvedValue({
        all: [
          {
            hash: 'abc123def',
            date: '2026-06-08T10:00:00Z',
            message: 'feat: add new feature',
            refs: 'HEAD -> main',
            body: '',
            author_name: 'Alice',
            author_email: 'alice@example.com',
          },
          {
            hash: '78901234',
            date: '2026-06-07T09:00:00Z',
            message: 'fix: resolve bug',
            refs: '',
            body: '',
            author_name: 'Bob',
            author_email: 'bob@example.com',
          },
        ],
        total: 2,
        latest: null,
      });

      const result = await getRecentChanges(fakeProjectPath, 5);

      expect(simpleGit).toHaveBeenCalledWith(fakeProjectPath);
      expect(mockLog).toHaveBeenCalledWith({ maxCount: 5 });
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        hash: 'abc123def',
        message: 'feat: add new feature',
        author: 'Alice',
        date: '2026-06-08T10:00:00Z',
        files: [],
      });
      expect(result[1]).toEqual({
        hash: '78901234',
        message: 'fix: resolve bug',
        author: 'Bob',
        date: '2026-06-07T09:00:00Z',
        files: [],
      });
    });

    it('should use default count of 10 when no count is provided', async () => {
      mockLog.mockResolvedValue({ all: [], total: 0, latest: null });

      await getRecentChanges(fakeProjectPath);

      expect(mockLog).toHaveBeenCalledWith({ maxCount: 10 });
    });

    it('should return empty array for empty git log', async () => {
      mockLog.mockResolvedValue({ all: [], total: 0, latest: null });

      const result = await getRecentChanges(fakeProjectPath);

      expect(result).toEqual([]);
    });
  });

  describe('getDiff', () => {
    const sampleCommit = {
      hash: 'abc123def',
      date: '2026-06-08T10:00:00Z',
      message: 'feat: add new feature',
      refs: '',
      body: '',
      author_name: 'Alice',
      author_email: 'alice@example.com',
    };

    it('should return parsed diff stats for a valid commit', async () => {
      mockLog.mockResolvedValue({
        all: [sampleCommit],
        total: 1,
        latest: null,
      });

      mockDiffSummary.mockResolvedValue({
        changed: 2,
        insertions: 10,
        deletions: 3,
        files: [
          { file: 'src/main.ts', insertions: 8, deletions: 1, changes: 9, binary: false },
          { file: 'src/utils.ts', insertions: 2, deletions: 2, changes: 4, binary: false },
        ],
      });

      const result = await getDiff(fakeProjectPath, 'abc123def');

      expect(result).not.toBeNull();
      expect(result!.hash).toBe('abc123def');
      expect(result!.message).toBe('feat: add new feature');
      expect(result!.author).toBe('Alice');
      expect(result!.files).toHaveLength(2);
      expect(result!.files[0]).toEqual({ path: 'src/main.ts', additions: 8, deletions: 1 });
      expect(result!.files[1]).toEqual({ path: 'src/utils.ts', additions: 2, deletions: 2 });
    });

    it('should return null for a non-existent commit hash', async () => {
      mockLog.mockResolvedValue({ all: [], total: 0, latest: null });

      const result = await getDiff(fakeProjectPath, 'nonexistent');

      expect(result).toBeNull();
    });

    it('should handle initial commit (no parent) gracefully', async () => {
      mockLog.mockResolvedValue({
        all: [sampleCommit],
        total: 1,
        latest: null,
      });

      // Mock diffSummary throws first (no parent), then succeeds with --root
      mockDiffSummary
        .mockRejectedValueOnce(new Error('fatal: bad revision'))
        .mockResolvedValueOnce({
          changed: 1,
          insertions: 5,
          deletions: 0,
          files: [
            { file: 'README.md', insertions: 5, deletions: 0, changes: 5, binary: false },
          ],
        });

      const result = await getDiff(fakeProjectPath, 'abc123def');

      expect(result).not.toBeNull();
      expect(result!.files).toHaveLength(1);
      expect(result!.files[0]).toEqual({ path: 'README.md', additions: 5, deletions: 0 });

      // Verify diffSummary was called first with hash^..hash, then with --root + hash
      expect(mockDiffSummary).toHaveBeenCalledWith(['abc123def^..abc123def']);
      expect(mockDiffSummary).toHaveBeenCalledWith(['--root', 'abc123def']);
    });
  });
});