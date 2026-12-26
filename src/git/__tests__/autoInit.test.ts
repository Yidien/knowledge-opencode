import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import simpleGit from 'simple-git';

// Mock simple-git
vi.mock('simple-git', () => {
  const mockInit = vi.fn();
  const mockAdd = vi.fn();
  const mockCommit = vi.fn();

  const mockGit = {
    init: mockInit,
    add: mockAdd,
    commit: mockCommit,
  };

  const factory = vi.fn(() => mockGit) as any;
  factory.__mockGit = mockGit;
  factory.__mockInit = mockInit;
  factory.__mockAdd = mockAdd;
  factory.__mockCommit = mockCommit;
  return { default: factory };
});

// Mock fs
vi.mock('fs', () => {
  const actual = vi.importActual('fs') as any;
  return {
    ...actual,
    existsSync: vi.fn(),
    writeFileSync: vi.fn(),
  };
});

import { initialize } from '../autoInit';

describe('autoInit', () => {
  const fakeProjectPath = '/fake/project';
  const kbNoteName = 'My Test Note';
  const mockFactory = vi.mocked(simpleGit) as any;
  const mockInit = mockFactory.__mockInit;
  const mockAdd = mockFactory.__mockAdd;
  const mockCommit = mockFactory.__mockCommit;
  const mockExistsSync = vi.mocked(fs.existsSync);
  const mockWriteFileSync = vi.mocked(fs.writeFileSync);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should call simple-git init() with the correct project path', async () => {
    mockInit.mockResolvedValue({ existing: false, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    mockAdd.mockResolvedValue('');
    mockCommit.mockResolvedValue({ commit: 'abc123', branch: 'master', summary: { changes: 1, insertions: 1, deletions: 0 }, author: null, root: true });

    // Mock .gitignore does not exist
    mockExistsSync.mockReturnValue(false);

    const result = await initialize(fakeProjectPath, kbNoteName);

    // Verify simple-git was created with the correct base directory
    expect(simpleGit).toHaveBeenCalledWith(fakeProjectPath);
    expect(mockInit).toHaveBeenCalledTimes(1);
    expect(result.path).toBe(fakeProjectPath);
  });

  it('should create .gitignore with correct patterns when one does not exist', async () => {
    mockInit.mockResolvedValue({ existing: false, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    mockAdd.mockResolvedValue('');
    mockCommit.mockResolvedValue({ commit: 'abc123', branch: 'master', summary: { changes: 1, insertions: 1, deletions: 0 }, author: null, root: true });

    // Mock .gitignore does not exist
    mockExistsSync.mockReturnValue(false);

    await initialize(fakeProjectPath, kbNoteName);

    expect(mockWriteFileSync).toHaveBeenCalledTimes(1);
    const writtenPath = mockWriteFileSync.mock.calls[0][0];
    const writtenContent = mockWriteFileSync.mock.calls[0][1];
    expect(writtenPath).toBe(path.join(fakeProjectPath, '.gitignore'));
    expect(writtenContent).toContain('.omo/plans/');
    expect(writtenContent).toContain('.omo/evidence/');
    expect(writtenContent).toContain('node_modules/');
  });

  it('should not overwrite existing .gitignore', async () => {
    mockInit.mockResolvedValue({ existing: false, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    mockAdd.mockResolvedValue('');
    mockCommit.mockResolvedValue({ commit: 'abc123', branch: 'master', summary: { changes: 1, insertions: 1, deletions: 0 }, author: null, root: true });

    // Mock .gitignore already exists
    mockExistsSync.mockReturnValue(true);

    await initialize(fakeProjectPath, kbNoteName);

    expect(mockWriteFileSync).not.toHaveBeenCalled();
  });

  it('should stage all files and create initial commit with correct message', async () => {
    mockInit.mockResolvedValue({ existing: false, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    mockAdd.mockResolvedValue('');
    mockCommit.mockResolvedValue({ commit: 'abc123', branch: 'master', summary: { changes: 1, insertions: 1, deletions: 0 }, author: null, root: true });

    mockExistsSync.mockReturnValue(false);

    await initialize(fakeProjectPath, kbNoteName);

    expect(mockAdd).toHaveBeenCalledWith('.');
    expect(mockCommit).toHaveBeenCalledWith(
      `init: project created from knowledge base note ${kbNoteName}`,
    );
  });

  it('should report created=true for a fresh repo and created=false for an existing repo', async () => {
    // Fresh repo
    mockInit.mockResolvedValue({ existing: false, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    mockAdd.mockResolvedValue('');
    mockCommit.mockResolvedValue({ commit: 'abc123', branch: 'master', summary: { changes: 1, insertions: 1, deletions: 0 }, author: null, root: true });
    mockExistsSync.mockReturnValue(true);

    const freshResult = await initialize(fakeProjectPath, kbNoteName);
    expect(freshResult.created).toBe(true);

    // Existing repo
    mockInit.mockResolvedValue({ existing: true, path: fakeProjectPath, gitDir: `${fakeProjectPath}/.git`, bare: false });
    const existingResult = await initialize(fakeProjectPath, kbNoteName);
    expect(existingResult.created).toBe(false);
  });
});