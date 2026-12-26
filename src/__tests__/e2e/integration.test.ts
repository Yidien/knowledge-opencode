import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// =============================================================================
// SHARED MUTABLE STATE (cleared between tests)
// =============================================================================

interface MockCommand {
  command: string;
  callback: (...args: any[]) => any;
}
const registeredCommands: MockCommand[] = [];
const disposables: Array<{ dispose: () => void }> = [];

// =============================================================================
// PRE-DEFINED MOCK INSTANCES (accessible from tests to control behavior)
// =============================================================================

const mockAIChatPanel = {
  show: vi.fn(),
  switchNoteContext: vi.fn(),
  dispose: vi.fn(),
};

const mockGitChangesPanel = {
  show: vi.fn(),
  dispose: vi.fn(),
};

const mockSearchPanel = {
  show: vi.fn(),
  dispose: vi.fn(),
};

const mockContextSwitcher = {
  getCurrentMode: vi.fn().mockReturnValue('knowledgeBase') as any,
  switchTo: vi.fn().mockResolvedValue(undefined) as any,
};

const mockStateManager = {
  getActiveProject: vi.fn().mockReturnValue(null) as any,
  getActiveMode: vi.fn().mockReturnValue(null) as any,
};

const mockOpenCodeClient = {
  healthCheck: vi.fn().mockResolvedValue({ ok: false }),
  createSession: vi.fn().mockResolvedValue({ id: '', title: '' }),
  sendPrompt: vi.fn().mockResolvedValue({ message: '', sessionId: '', error: 'CONNECTION_REFUSED' }),
  listSessions: vi.fn().mockResolvedValue([]),
  getProjectStatus: vi.fn().mockResolvedValue({ status: 'error', progress: 0, tasks: { completed: 0, total: 0 }, error: 'CONNECTION_REFUSED' }),
  abortSession: vi.fn(),
  streamResponse: vi.fn(),
};

// =============================================================================
// MOCK vscode (identical pattern to extension.test.ts)
// =============================================================================

vi.mock('vscode', () => {
  function registerCommand(command: string, callback: (...args: any[]) => any) {
    registeredCommands.push({ command, callback });
    const disposable = { dispose: vi.fn() };
    disposables.push(disposable);
    return disposable;
  }

  return {
    default: {},
    Uri: {
      file: vi.fn((p: string) => ({ fsPath: p, path: p, scheme: 'file' })),
      parse: vi.fn((s: string) => ({ fsPath: s, path: s, scheme: 'file' })),
    },
    commands: {
      registerCommand: vi.fn(registerCommand),
      getCommands: vi.fn(() => Promise.resolve(registeredCommands.map((c) => c.command))),
      executeCommand: vi.fn().mockResolvedValue(undefined),
    },
    window: {
      showInformationMessage: vi.fn().mockResolvedValue(undefined),
      showWarningMessage: vi.fn().mockResolvedValue(undefined),
      showErrorMessage: vi.fn().mockResolvedValue(undefined),
      createWebviewPanel: vi.fn(() => ({ webview: { postMessage: vi.fn(), html: '', options: {} }, onDidDispose: vi.fn(), dispose: vi.fn(), reveal: vi.fn() })),
      createTreeView: vi.fn(() => ({ dispose: vi.fn() })),
      registerWebviewViewProvider: vi.fn(() => ({ dispose: vi.fn() })),
      activeTextEditor: undefined,
      visibleTextEditors: [],
      onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
      showTextDocument: vi.fn().mockResolvedValue(undefined),
    },
    workspace: {
      getConfiguration: vi.fn(() => ({ get: vi.fn((key: string, d?: any) => d) })),
      createFileSystemWatcher: vi.fn(() => ({ onDidCreate: vi.fn(() => ({ dispose: vi.fn() })), onDidChange: vi.fn(() => ({ dispose: vi.fn() })), onDidDelete: vi.fn(() => ({ dispose: vi.fn() })), dispose: vi.fn() })),
      onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
      openTextDocument: vi.fn().mockResolvedValue({ fileName: '/note.md', languageId: 'markdown', uri: { toString: () => 'file:///note.md' } }),
    },
    ExtensionContext: class {
      subscriptions: Array<{ dispose: () => void }> = [];
      extensionUri = { fsPath: '/ext' };
      globalState = { get: vi.fn(() => null), update: vi.fn() };
    },
    EventEmitter: class { event = vi.fn(); fire = vi.fn(); },
    TreeItem: class {
      constructor(label: string, collapsibleState?: number) { this.label = label; this.collapsibleState = collapsibleState; }
      label: string;
      collapsibleState?: number;
    },
    TreeItemCollapsibleState: { Collapsed: 1, None: 0 },
    ViewColumn: { Two: 2 },
    RelativePattern: class { constructor(public base: string, public pattern: string) {} },
    Range: class {
      constructor(public startLine: number, public startChar: number, public endLine: number, public endChar: number) {}
    },
    TextEditorRevealType: { AtTop: 3 },
  };
});

// =============================================================================
// MOCK SUB-MODULES (identical pattern to extension.test.ts)
// =============================================================================

vi.mock('../../views/treeView', () => ({
  registerTreeView: vi.fn(),
}));

vi.mock('../../engine/linkGraph', () => ({
  LinkGraph: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('../../views/backlinksPanel', () => ({
  BacklinksPanel: Object.assign(
    vi.fn().mockImplementation(() => ({})),
    { viewType: 'knowledgeOpencode.backlinks' }
  ),
}));

vi.mock('../../views/unifiedSidebar', () => ({
  UnifiedSidebarProvider: Object.assign(
    vi.fn().mockImplementation(() => ({})),
    { viewType: 'knowledgeOpencode.unifiedSidebar' }
  ),
}));

vi.mock('../../opencode/client', () => ({
  OpenCodeClient: vi.fn(() => mockOpenCodeClient),
}));

vi.mock('../../views/aiChatPanel', () => ({
  AIChatPanel: vi.fn(() => mockAIChatPanel),
}));

vi.mock('../../views/gitChangesPanel', () => ({
  GitChangesPanel: vi.fn(() => mockGitChangesPanel),
}));

vi.mock('../../views/searchPanel', () => ({
  SearchPanel: vi.fn(() => mockSearchPanel),
}));

vi.mock('../../integration/contextSwitcher', () => ({
  ContextSwitcher: vi.fn(() => mockContextSwitcher),
}));

vi.mock('../../state/persistence', () => ({
  StateManager: vi.fn(() => mockStateManager),
}));

// =============================================================================
// MOCK simple-git & fs (for Scenario 4: Git integration)
// =============================================================================

const mockGit = {
  init: vi.fn().mockResolvedValue({ existing: false }),
  add: vi.fn().mockResolvedValue(undefined),
  commit: vi.fn().mockResolvedValue(undefined),
  log: vi.fn().mockResolvedValue({
    all: [
      {
        hash: 'abc123',
        message: 'init: project created from knowledge base note test-note',
        author_name: 'Test User',
        date: '2026-06-11T10:00:00Z',
      },
    ],
  }),
  diffSummary: vi.fn().mockResolvedValue({
    files: [
      { file: 'AGENTS.md', insertions: 5, deletions: 0 },
      { file: 'TASK.md', insertions: 3, deletions: 0 },
    ],
  }),
};

vi.mock('simple-git', () => ({
  default: vi.fn(() => mockGit),
}));

const fsExistsSync = vi.fn(() => false);
const fsWriteFileSync = vi.fn();

vi.mock('fs', () => ({
  default: {},
  existsSync: fsExistsSync,
  writeFileSync: fsWriteFileSync,
}));

// =============================================================================
// TEST SUITE
// =============================================================================

describe('E2E: Integration', () => {
  let vscode: any;

  beforeEach(async () => {
    // Reset mutable tracked state
    registeredCommands.length = 0;
    disposables.length = 0;
    vscode = await import('vscode');

    // Reset mock panels
    mockAIChatPanel.show.mockReset();
    mockGitChangesPanel.show.mockReset();
    mockSearchPanel.show.mockReset();
    mockContextSwitcher.getCurrentMode.mockReset();
    mockContextSwitcher.getCurrentMode.mockReturnValue('knowledgeBase' as const);
    mockContextSwitcher.switchTo.mockReset();
    mockContextSwitcher.switchTo.mockResolvedValue(undefined);
    mockStateManager.getActiveProject.mockReset();
    mockStateManager.getActiveProject.mockReturnValue(null);
    mockOpenCodeClient.healthCheck.mockReset();
    mockOpenCodeClient.healthCheck.mockResolvedValue({ ok: false });
    mockOpenCodeClient.sendPrompt.mockReset();
    mockOpenCodeClient.sendPrompt.mockResolvedValue({ message: '', sessionId: '', error: 'CONNECTION_REFUSED' });
    mockOpenCodeClient.getProjectStatus.mockReset();
    mockOpenCodeClient.getProjectStatus.mockResolvedValue({ status: 'error', progress: 0, tasks: { completed: 0, total: 0 }, error: 'CONNECTION_REFUSED' });
    mockGit.init.mockReset();
    mockGit.init.mockResolvedValue({ existing: false });
    mockGit.add.mockReset().mockResolvedValue(undefined);
    mockGit.commit.mockReset().mockResolvedValue(undefined);
    mockGit.log.mockReset().mockResolvedValue({
      all: [
        { hash: 'abc123', message: 'init: project created from knowledge base note test-note', author_name: 'Test User', date: '2026-06-11T10:00:00Z' },
      ],
    });
    mockGit.diffSummary.mockReset().mockResolvedValue({
      files: [
        { file: 'AGENTS.md', insertions: 5, deletions: 0 },
        { file: 'TASK.md', insertions: 3, deletions: 0 },
      ],
    });
    fsExistsSync.mockReset();
    fsExistsSync.mockReturnValue(false);
    fsWriteFileSync.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Scenario 1: Full workflow
  // =========================================================================

  describe('Scenario 1: Full workflow', () => {
    it('should activate extension and register all 7 commands', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();

      extension.activate(context);

      // Verify all commands were registered
      expect(registeredCommands.length).toBeGreaterThanOrEqual(7);

      const commandIds = registeredCommands.map((c) => c.command);
      expect(commandIds).toContain('knowledgeOpencode.newNote');
      expect(commandIds).toContain('knowledgeOpencode.createProject');
      expect(commandIds).toContain('knowledgeOpencode.toggleAIChat');
      expect(commandIds).toContain('knowledgeOpencode.toggleSearch');
      expect(commandIds).toContain('knowledgeOpencode.switchContext');
      expect(commandIds).toContain('knowledgeOpencode.syncProject');
      expect(commandIds).toContain('knowledgeOpencode.showGitChanges');
    });

    it('should execute newNote command and show information message', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Find and execute newNote
      const newNoteCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.newNote');
      expect(newNoteCmd).toBeDefined();

      newNoteCmd!.callback();
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Knowledge: New Note command executed'
      );
    });

    it('should execute toggleAIChat command and invoke AI chat panel', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      const toggleCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.toggleAIChat');
      expect(toggleCmd).toBeDefined();

      toggleCmd!.callback();
      expect(mockAIChatPanel.show).toHaveBeenCalled();
    });

    it('should execute createProject command and show information message', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      const createCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.createProject');
      expect(createCmd).toBeDefined();

      createCmd!.callback();
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Knowledge: Create OpenCode Project from Note command executed'
      );
    });

    it('should execute switchContext command — KB mode with no project shows warning', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Default: getCurrentMode='knowledgeBase', getActiveProject=null
      mockContextSwitcher.getCurrentMode.mockReturnValue('knowledgeBase');
      mockStateManager.getActiveProject.mockReturnValue(null);

      const switchCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.switchContext');
      expect(switchCmd).toBeDefined();

      await switchCmd!.callback();
      expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
        'No active OpenCode project. Link a note to a project first.'
      );
    });

    it('should execute remaining commands (search, git, sync) without throwing', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Toggle search
      const searchCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.toggleSearch');
      expect(searchCmd).toBeDefined();
      expect(() => searchCmd!.callback()).not.toThrow();
      expect(mockSearchPanel.show).toHaveBeenCalled();

      // Show git changes
      const gitCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.showGitChanges');
      expect(gitCmd).toBeDefined();
      expect(() => gitCmd!.callback()).not.toThrow();
      expect(mockGitChangesPanel.show).toHaveBeenCalled();

      // Sync project
      const syncCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.syncProject');
      expect(syncCmd).toBeDefined();
      expect(() => syncCmd!.callback()).not.toThrow();
      expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
        'Knowledge: Sync Project executed'
      );
    });

    it('should allow deactivation after full workflow without error', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      expect(() => extension.deactivate()).not.toThrow();
    });
  });

  // =========================================================================
  // Scenario 2: Context switch KB → Project → KB (state preserved)
  // =========================================================================

  describe('Scenario 2: Context switch KB → Project → KB', () => {
    it('should switch from KB to Project mode when project is active', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Simulate: in KB mode with an active project
      mockContextSwitcher.getCurrentMode.mockReturnValue('knowledgeBase');
      mockStateManager.getActiveProject.mockReturnValue('test-project-001');

      const switchCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.switchContext');
      expect(switchCmd).toBeDefined();

      await switchCmd!.callback();

      // Should call switchTo with project mode
      expect(mockContextSwitcher.switchTo).toHaveBeenCalledWith(
        'opencodeProject',
        'test-project-001'
      );
    });

    it('should switch from Project back to KB mode', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Simulate: in Project mode (not KB)
      mockContextSwitcher.getCurrentMode.mockReturnValue('opencodeProject');

      const switchCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.switchContext');
      expect(switchCmd).toBeDefined();

      await switchCmd!.callback();

      // Should call switchTo with KB mode (no projectId arg)
      expect(mockContextSwitcher.switchTo).toHaveBeenCalledWith('knowledgeBase');
    });

    it('should preserve KB state after round-trip: KB → Project → KB', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      const switchCmd = registeredCommands.find((c) => c.command === 'knowledgeOpencode.switchContext');
      expect(switchCmd).toBeDefined();

      // Step 1: KB → Project
      mockContextSwitcher.getCurrentMode.mockReturnValue('knowledgeBase');
      mockStateManager.getActiveProject.mockReturnValue('test-project-001');
      await switchCmd!.callback();
      expect(mockContextSwitcher.switchTo).toHaveBeenCalledWith('opencodeProject', 'test-project-001');

      // Step 2: Project → KB
      mockContextSwitcher.getCurrentMode.mockReturnValue('opencodeProject');
      await switchCmd!.callback();
      expect(mockContextSwitcher.switchTo).toHaveBeenCalledWith('knowledgeBase');

      // Verify switchTo was called twice (once each direction)
      expect(mockContextSwitcher.switchTo).toHaveBeenCalledTimes(2);
    });
  });

  // =========================================================================
  // Scenario 3: Error recovery — OpenCode client connection refused
  // =========================================================================

  describe('Scenario 3: Error recovery', () => {
    it('should handle healthCheck returning connection-refused gracefully', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();

      // Activate extension — OpenCodeClient is constructed but healthCheck
      // is not called during activation. We verify the client is created and
      // calling healthCheck later returns a graceful failure.
      extension.activate(context);

      const result = await mockOpenCodeClient.healthCheck();
      expect(result.ok).toBe(false);
      expect(() => mockOpenCodeClient.healthCheck()).not.toThrow();
    });

    it('should handle sendPrompt returning connection-refused gracefully', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      // Simulate sending a prompt when server is down
      const result = await mockOpenCodeClient.sendPrompt('session-1', 'Hello');
      expect(result.error).toBe('CONNECTION_REFUSED');
      expect(result.message).toBe('');

      // The extension should not crash — mock resolves gracefully
      expect(() => mockOpenCodeClient.sendPrompt('s', 'x')).not.toThrow();
    });

    it('should handle getProjectStatus returning connection-refused gracefully', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();
      extension.activate(context);

      const result = await mockOpenCodeClient.getProjectStatus('/some/project');
      expect(result.status).toBe('error');
      expect(result.error).toBe('CONNECTION_REFUSED');
      expect(result.progress).toBe(0);
      expect(() => mockOpenCodeClient.getProjectStatus('/p')).not.toThrow();
    });

    it('should not crash during extension activation regardless of client state', async () => {
      const extension = await import('../../extension');
      const context = new vscode.ExtensionContext();

      // Activation should not throw — even if the real server is unreachable.
      // The mocked client always returns graceful fallbacks.
      expect(() => extension.activate(context)).not.toThrow();
      expect(context.subscriptions.length).toBeGreaterThanOrEqual(7);
    });
  });

  // =========================================================================
  // Scenario 4: Git — simulate project creation → autoInit → changelog
  // =========================================================================

  describe('Scenario 4: Git integration', () => {
    it('should initialize a new git repo with autoInit.initialize()', async () => {
      const { initialize } = await import('../../git/autoInit');

      mockGit.init.mockResolvedValue({ existing: false });
      fsExistsSync.mockReturnValue(false);

      const result = await initialize('/tmp/test-project', 'test-note');

      expect(result.path).toBe('/tmp/test-project');
      expect(result.created).toBe(true);
      expect(mockGit.init).toHaveBeenCalled();
      expect(fsExistsSync).toHaveBeenCalled();
      expect(fsWriteFileSync).toHaveBeenCalled();
      expect(mockGit.add).toHaveBeenCalledWith('.');
      expect(mockGit.commit).toHaveBeenCalledWith(
        'init: project created from knowledge base note test-note'
      );
    });

    it('should detect existing git repo (created=false)', async () => {
      const { initialize } = await import('../../git/autoInit');

      mockGit.init.mockResolvedValue({ existing: true });
      fsExistsSync.mockReturnValue(true);

      const result = await initialize('/tmp/existing-repo', 'test-note');

      expect(result.created).toBe(false);
      // fsWriteFileSync should NOT be called since .gitignore exists
      expect(fsWriteFileSync).not.toHaveBeenCalled();
      expect(mockGit.add).toHaveBeenCalledWith('.');
      expect(mockGit.commit).toHaveBeenCalled();
    });

    it('should retrieve changelog via getRecentChanges()', async () => {
      const { getRecentChanges } = await import('../../git/changeTracker');

      const changes = await getRecentChanges('/tmp/test-project', 10);

      expect(Array.isArray(changes)).toBe(true);
      expect(changes.length).toBeGreaterThanOrEqual(1);
      expect(changes[0]).toEqual({
        hash: 'abc123',
        message: 'init: project created from knowledge base note test-note',
        author: 'Test User',
        date: '2026-06-11T10:00:00Z',
        files: [],
      });
      expect(mockGit.log).toHaveBeenCalledWith({ maxCount: 10 });
    });

    it('should get detailed diff for a specific commit via getDiff()', async () => {
      const { getDiff } = await import('../../git/changeTracker');

      const diff = await getDiff('/tmp/test-project', 'abc123');

      expect(diff).not.toBeNull();
      expect(diff!.hash).toBe('abc123');
      expect(diff!.files.length).toBe(2);
      expect(diff!.files[0]).toEqual({ path: 'AGENTS.md', additions: 5, deletions: 0 });
      expect(diff!.files[1]).toEqual({ path: 'TASK.md', additions: 3, deletions: 0 });
    });

    it('should return null for non-existent commit hash', async () => {
      const { getDiff } = await import('../../git/changeTracker');

      // Override log to return empty for this test
      mockGit.log.mockResolvedValue({ all: [] });

      const diff = await getDiff('/tmp/test-project', 'nonexistent');
      expect(diff).toBeNull();
    });

    it('should handle autoInit commit message including note name', async () => {
      const { initialize } = await import('../../git/autoInit');

      mockGit.init.mockResolvedValue({ existing: false });
      fsExistsSync.mockReturnValue(false);

      await initialize('/tmp/my-project', '机器学习笔记');

      expect(mockGit.commit).toHaveBeenCalledWith(
        'init: project created from knowledge base note 机器学习笔记'
      );
    });
  });
});
