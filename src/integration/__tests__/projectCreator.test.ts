/**
 * Tests for ProjectCreator.
 *
 * All file-system operations are mocked — no real I/O.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProjectCreator } from '../projectCreator';
import { OpenCodeClient } from '../../opencode/client';

// ---------------------------------------------------------------------------
// Mock fs — use vi.hoisted so the factory object exists at hoist time
// ---------------------------------------------------------------------------

const mockFs = vi.hoisted(() => ({
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
  default: {} as Record<string, unknown>,
}));

vi.mock('fs', () => mockFs);

// ---------------------------------------------------------------------------
// Mock OpenCodeClient
// ---------------------------------------------------------------------------

function createMockClient(): OpenCodeClient {
  return {
    createSession: vi.fn(),
    sendPrompt: vi.fn(),
  } as unknown as OpenCodeClient;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NOTE_PATH = '/kb/notes/my-note.md';
const KB_ROOT = '/kb';

function makeNoteContent(
  frontmatter: Record<string, string> | null,
  body: string,
): string {
  if (!frontmatter) return body;
  const fmLines = [
    '---',
    ...Object.entries(frontmatter).map(([k, v]) => `${k}: ${v}`),
    '---',
    '',
  ];
  return fmLines.join('\n') + body;
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('ProjectCreator', () => {
  let client: OpenCodeClient;
  let creator: ProjectCreator;

  beforeEach(() => {
    vi.clearAllMocks();
    client = createMockClient();
    creator = new ProjectCreator(client);

    // Default: note exists, has frontmatter with title
    mockFs.existsSync.mockReturnValue(true);
    mockFs.readFileSync.mockReturnValue(
      makeNoteContent({ title: 'My Research Topic' }, '# My Research Topic\n\nSome content to work on.'),
    );
    mockFs.writeFileSync.mockImplementation(() => {});
    mockFs.mkdirSync.mockImplementation(() => {});

    (client.createSession as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'ses_test123',
      title: 'My Research Topic',
    });
    (client.sendPrompt as ReturnType<typeof vi.fn>).mockResolvedValue({
      message: 'OK',
      sessionId: 'ses_test123',
    });
  });

  // -----------------------------------------------------------------------
  // 1. Create project sends note content as prompt
  // -----------------------------------------------------------------------

  it('creates session and sends note body as prompt', async () => {
    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(client.createSession).toHaveBeenCalledWith('My Research Topic');
    expect(client.sendPrompt).toHaveBeenCalledWith(
      'ses_test123',
      expect.stringContaining('Some content to work on'),
    );
    expect(result.type).toBe('created');
    expect(result.project.sessionId).toBe('ses_test123');
  });

  // -----------------------------------------------------------------------
  // 2. Frontmatter updated with project metadata
  // -----------------------------------------------------------------------

  it('writes updated frontmatter with project metadata', async () => {
    await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(mockFs.writeFileSync).toHaveBeenCalledOnce();
    const written = mockFs.writeFileSync.mock.calls[0][1] as string;
    expect(written).toContain('opencodeProject:');
    expect(written).toContain('opencodeSessionId: ses_test123');
    expect(written).toContain('opencodeStatus: created');
    expect(written).toContain('createdAt:');
    expect(written).toContain('title: My Research Topic');
  });

  // -----------------------------------------------------------------------
  // 3. Already linked note returns existing project (resumed)
  // -----------------------------------------------------------------------

  it('returns existing project when note already has opencodeProject', async () => {
    mockFs.readFileSync.mockReturnValue(
      makeNoteContent(
        {
          title: 'Existing Project',
          opencodeProject: '/projects/existing',
          opencodeSessionId: 'ses_existing',
          opencodeStatus: 'created',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        '# Existing Project\n\nAlready linked.',
      ),
    );

    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(result.type).toBe('resumed');
    expect(result.project.projectDir).toBe('/projects/existing');
    expect(result.project.sessionId).toBe('ses_existing');
    expect(result.project.createdAt).toBe('2026-01-01T00:00:00.000Z');
    // Should NOT have called sendPrompt or createSession
    expect(client.createSession).not.toHaveBeenCalled();
    expect(client.sendPrompt).not.toHaveBeenCalled();
    expect(mockFs.writeFileSync).not.toHaveBeenCalled();
  });

  // -----------------------------------------------------------------------
  // 4. Non-existent note returns error
  // -----------------------------------------------------------------------

  it('throws when note file does not exist', async () => {
    mockFs.existsSync.mockReturnValue(false);

    await expect(
      creator.createFromNote('/kb/notes/missing.md', KB_ROOT),
    ).rejects.toThrow('Note not found');
  });

  // -----------------------------------------------------------------------
  // 5. Empty note handled gracefully
  // -----------------------------------------------------------------------

  it('creates project from empty note with fallback prompt', async () => {
    mockFs.readFileSync.mockReturnValue(
      makeNoteContent({ title: 'Empty Note' }, ''),
    );

    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(client.createSession).toHaveBeenCalledWith('Empty Note');
    expect(client.sendPrompt).toHaveBeenCalledWith(
      'ses_test123',
      expect.stringContaining('empty'),
    );
    expect(result.type).toBe('created');
  });

  // -----------------------------------------------------------------------
  // 6. Title from frontmatter used for session and project dir
  // -----------------------------------------------------------------------

  it('uses frontmatter title for session and project directory', async () => {
    mockFs.readFileSync.mockReturnValue(
      makeNoteContent({ title: 'Complex AI Research' }, '# Content'),
    );

    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(client.createSession).toHaveBeenCalledWith('Complex AI Research');
    // Project dir should be slugified from the title
    expect(mockFs.mkdirSync).toHaveBeenCalledWith(
      expect.stringContaining('complex-ai-research'),
      { recursive: true },
    );
    expect(result.project.noteTitle).toBe('Complex AI Research');
  });

  // -----------------------------------------------------------------------
  // 7. Title from filename when no frontmatter title
  // -----------------------------------------------------------------------

  it('falls back to filename for title when frontmatter has no title', async () => {
    mockFs.readFileSync.mockReturnValue(
      makeNoteContent({ tags: '[research]' }, '# Content'),
    );

    await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(client.createSession).toHaveBeenCalledWith('my-note');
  });

  // -----------------------------------------------------------------------
  // 8. Creates project directory from note title
  // -----------------------------------------------------------------------

  it('creates project directory under opencode-projects sibling', async () => {
    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    expect(mockFs.mkdirSync).toHaveBeenCalledWith(
      expect.stringContaining('opencode-projects'),
      { recursive: true },
    );
    expect(mockFs.mkdirSync).toHaveBeenCalledWith(
      expect.stringContaining('my-research-topic'),
      { recursive: true },
    );
    expect(result.project.projectDir).toBe(
      mockFs.mkdirSync.mock.calls[0][0],
    );
  });

  // -----------------------------------------------------------------------
  // 9. Uses custom projects root when configured
  // -----------------------------------------------------------------------

  it('uses custom projectsRoot when provided in options', async () => {
    const customCreator = new ProjectCreator(client, {
      projectsRoot: '/custom-projects',
    });

    await customCreator.createFromNote(NOTE_PATH, KB_ROOT);

    // Windows uses backslashes, POSIX forward slashes
    const calledPath = mockFs.mkdirSync.mock.calls[0][0] as string;
    expect(calledPath).toContain('custom-projects');
    expect(calledPath).toContain('my-research-topic');
  });

  // -----------------------------------------------------------------------
  // 10. Handles note with no frontmatter at all
  // -----------------------------------------------------------------------

  it('handles note with no frontmatter at all', async () => {
    mockFs.readFileSync.mockReturnValue(
      '# No Frontmatter\n\nJust some content.',
    );

    const result = await creator.createFromNote(NOTE_PATH, KB_ROOT);

    // Falls back to filename (basename without extension)
    expect(client.createSession).toHaveBeenCalledWith('my-note');
    expect(client.sendPrompt).toHaveBeenCalledWith(
      'ses_test123',
      expect.stringContaining('Just some content.'),
    );
    expect(result.type).toBe('created');
  });
});