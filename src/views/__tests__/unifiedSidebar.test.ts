import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock vscode module
// ---------------------------------------------------------------------------

const mockPostMessage = vi.fn();
const mockOnDidReceiveMessage = vi.fn();
const mockOnDidDispose = vi.fn();
const mockOnDidChangeActiveTextEditor = vi.fn();
const mockExecuteCommand = vi.fn();

const createMockWebviewView = () => ({
  webview: {
    options: {} as Record<string, unknown>,
    html: '',
    postMessage: mockPostMessage,
    onDidReceiveMessage: mockOnDidReceiveMessage,
    cspSource: 'https://test.vscode-webview.net',
  },
  onDidDispose: mockOnDidDispose,
});

vi.mock('vscode', () => ({
  default: {
    window: {
      activeTextEditor: undefined as any,
      onDidChangeActiveTextEditor: mockOnDidChangeActiveTextEditor,
    },
    commands: {
      executeCommand: mockExecuteCommand,
    },
  },
  window: {
    activeTextEditor: undefined as any,
    onDidChangeActiveTextEditor: mockOnDidChangeActiveTextEditor,
  },
  commands: {
    executeCommand: mockExecuteCommand,
  },
}));

// ---------------------------------------------------------------------------
// Mock LinkGraph
// ---------------------------------------------------------------------------

const mockGetBacklinks = vi.fn((): Array<{ source: string; context: string }> => []);
const mockGetNodeTitle = vi.fn((id: string) => id);

vi.mock('../../engine/linkGraph', () => ({
  LinkGraph: vi.fn().mockImplementation(() => ({
    getBacklinks: mockGetBacklinks,
    getNodeTitle: mockGetNodeTitle,
  })),
}));

// ---------------------------------------------------------------------------
// Mock OpenCodeClient
// ---------------------------------------------------------------------------

const mockGetProjectStatus = vi.fn(async () => ({
  status: 'building',
  progress: 42,
  tasks: { completed: 3, total: 7 },
}));

vi.mock('../../opencode/client', () => ({
  OpenCodeClient: vi.fn().mockImplementation(() => ({
    getProjectStatus: mockGetProjectStatus,
  })),
}));

// ---------------------------------------------------------------------------
// Mock frontmatter
// ---------------------------------------------------------------------------

vi.mock('../../engine/frontmatter', () => ({
  extractFrontmatter: vi.fn(() => null),
  hasFrontmatter: vi.fn(() => false),
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('UnifiedSidebarProvider', () => {
  let UnifiedSidebarProvider: typeof import('../unifiedSidebar').UnifiedSidebarProvider;

  // Mock dependencies passed to the constructor
  const mockLinkGraph = { getBacklinks: mockGetBacklinks, getNodeTitle: mockGetNodeTitle } as any;
  const mockClient = { getProjectStatus: mockGetProjectStatus } as any;
  const mockExtensionUri = { fsPath: '/ext' } as any;

  function createProvider() {
    return new UnifiedSidebarProvider(mockExtensionUri, mockLinkGraph, mockClient);
  }

  beforeEach(async () => {
    vi.clearAllMocks();

    // Dynamic import so mocks are in place
    const mod = await import('../unifiedSidebar');
    UnifiedSidebarProvider = mod.UnifiedSidebarProvider;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── Test 1: viewType constant ──────────────────────────────────────────────
  it('should expose correct viewType for package.json registration', () => {
    expect(UnifiedSidebarProvider.viewType).toBe(
      'knowledgeOpencode.unifiedSidebar',
    );
  });

  // ── Test 2: getStatusBadge — planning status ──────────────────────────────
  it('should return lightbulb icon for planning status', () => {
    const provider = createProvider();
    const badge = provider.getStatusBadge('planning', 10, 'my-project');

    expect(badge).toEqual({
      icon: 'lightbulb',
      label: 'Planning',
      progress: 10,
      projectName: 'my-project',
    });
  });

  // ── Test 3: getStatusBadge — building status ──────────────────────────────
  it('should return spinning gear icon for building status', () => {
    const provider = createProvider();
    const badge = provider.getStatusBadge('building', 55, 'test-proj');

    expect(badge).toEqual({
      icon: 'gear~spin',
      label: 'Building',
      progress: 55,
      projectName: 'test-proj',
    });
  });

  // ── Test 4: getStatusBadge — done status ──────────────────────────────────
  it('should return check-all icon for done status', () => {
    const provider = createProvider();
    const badge = provider.getStatusBadge('done', 100, 'finished-project');

    expect(badge).toEqual({
      icon: 'check-all',
      label: 'Done',
      progress: 100,
      projectName: 'finished-project',
    });
  });

  // ── Test 5: getStatusBadge — unknown status ───────────────────────────────
  it('should return question icon for unknown status', () => {
    const provider = createProvider();
    const badge = provider.getStatusBadge('unknown', 0, '');

    expect(badge.icon).toBe('question');
    expect(badge.label).toBe('Unknown');
  });

  // ── Test 6: getStatusBadge — reviewing status ─────────────────────────────
  it('should return eye icon for reviewing status', () => {
    const provider = createProvider();
    const badge = provider.getStatusBadge('reviewing', 80, 'review-proj');

    expect(badge).toEqual({
      icon: 'eye',
      label: 'Reviewing',
      progress: 80,
      projectName: 'review-proj',
    });
  });

  // ── Test 7: detectNoteContext — linked note ───────────────────────────────
  it('should detect linked context when backlinks exist', () => {
    mockGetBacklinks.mockReturnValueOnce([
      { source: '/notes/source.md', context: 'some context' },
    ]);

    const provider = createProvider();
    const ctx = provider.detectNoteContext('/notes/target.md');
    expect(ctx).toBe('linked');
  });

  // ── Test 8: detectNoteContext — unlinked note ─────────────────────────────
  it('should detect unlinked context when no backlinks exist', () => {
    mockGetBacklinks.mockReturnValueOnce([]);

    const provider = createProvider();
    const ctx = provider.detectNoteContext('/notes/orphan.md');
    expect(ctx).toBe('unlinked');
  });

  // ── Test 9: resolveWebviewView sets HTML ──────────────────────────────────
  it('should set webview HTML on resolveWebviewView', () => {
    const provider = createProvider();
    const wvv = createMockWebviewView();
    provider.resolveWebviewView(wvv as any, {} as any, {} as any);

    expect(wvv.webview.html).toContain('<!DOCTYPE html>');
    expect(wvv.webview.html).toContain('Knowledge+OpenCode');
    expect(wvv.webview.html).toContain('status-badge');
    expect(wvv.webview.html).toContain('progress');
  });

  // ── Test 10: resolveWebviewView enables scripts ───────────────────────────
  it('should enable scripts in webview options', () => {
    const provider = createProvider();
    const wvv = createMockWebviewView();
    provider.resolveWebviewView(wvv as any, {} as any, {} as any);

    expect(wvv.webview.options.enableScripts).toBe(true);
  });

  // ── Test 11: dispose cleans up ────────────────────────────────────────────
  it('should dispose without error', () => {
    const provider = createProvider();
    expect(() => provider.dispose()).not.toThrow();
  });

  // ── Test 12: getCurrentContext defaults to unknown ────────────────────────
  it('should default to unknown context before any editor update', () => {
    const provider = createProvider();
    expect(provider.getCurrentContext()).toBe('unknown');
  });

  // ── Test 13: updateForEditor sends SIDEBAR_UPDATE for non-markdown ────────
  it('should send unknown context for non-markdown files', async () => {
    const provider = createProvider();
    const wvv = createMockWebviewView();
    provider.resolveWebviewView(wvv as any, {} as any, {} as any);

    const mockEditor = {
      document: {
        languageId: 'typescript',
        fileName: '/code/file.ts',
        getText: () => '',
      },
    } as any;

    await provider.updateForEditor(mockEditor);

    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SIDEBAR_UPDATE',
        payload: expect.objectContaining({
          context: 'unknown',
        }),
      }),
    );
  });
});
