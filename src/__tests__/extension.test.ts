import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Track registered commands across mock instances
interface MockCommand {
  command: string;
  callback: (...args: any[]) => any;
}
const registeredCommands: MockCommand[] = [];
const disposables: Array<{ dispose: () => void }> = [];

// Mock vscode module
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
    },
    window: {
      showInformationMessage: vi.fn(),
      showWarningMessage: vi.fn(),
      createWebviewPanel: vi.fn(() => ({ webview: { postMessage: vi.fn(), html: '', options: {} }, onDidDispose: vi.fn(), dispose: vi.fn(), reveal: vi.fn() })),
      createTreeView: vi.fn(() => ({ dispose: vi.fn() })),
      registerWebviewViewProvider: vi.fn(() => ({ dispose: vi.fn() })),
      activeTextEditor: undefined,
      onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
    },
    workspace: {
      getConfiguration: vi.fn(() => ({ get: vi.fn((key: string, d?: any) => d) })),
      createFileSystemWatcher: vi.fn(() => ({ onDidCreate: vi.fn(() => ({ dispose: vi.fn() })), onDidChange: vi.fn(() => ({ dispose: vi.fn() })), onDidDelete: vi.fn(() => ({ dispose: vi.fn() })), dispose: vi.fn() })),
      onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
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
  };
});

// Mock treeView module to avoid fs imports
vi.mock('../views/treeView', () => ({
  registerTreeView: vi.fn(),
}));

// Mock LinkGraph
vi.mock('../engine/linkGraph', () => ({
  LinkGraph: vi.fn().mockImplementation(() => ({})),
}));

// Mock BacklinksPanel
vi.mock('../views/backlinksPanel', () => ({
  BacklinksPanel: Object.assign(
    vi.fn().mockImplementation(() => ({})),
    { viewType: 'knowledgeOpencode.backlinks' }
  ),
}));

// Mock UnifiedSidebarProvider
vi.mock('../views/unifiedSidebar', () => ({
  UnifiedSidebarProvider: Object.assign(
    vi.fn().mockImplementation(() => ({})),
    { viewType: 'knowledgeOpencode.unifiedSidebar' }
  ),
}));

// Mock OpenCodeClient
vi.mock('../opencode/client', () => ({
  OpenCodeClient: vi.fn().mockImplementation(() => ({})),
}));

// Mock AIChatPanel
vi.mock('../views/aiChatPanel', () => {
  const mockInstance = {
    show: vi.fn(),
    switchNoteContext: vi.fn(),
    dispose: vi.fn(),
  };
  return {
    AIChatPanel: vi.fn(() => mockInstance),
  };
});

// Mock GitChangesPanel
vi.mock('../views/gitChangesPanel', () => {
  const mockInstance = {
    show: vi.fn(),
    dispose: vi.fn(),
  };
  return {
    GitChangesPanel: vi.fn(() => mockInstance),
  };
});

// Mock SearchPanel
vi.mock('../views/searchPanel', () => {
  const mockInstance = {
    show: vi.fn(),
    dispose: vi.fn(),
  };
  return {
    SearchPanel: vi.fn(() => mockInstance),
  };
});

// Mock ContextSwitcher
vi.mock('../integration/contextSwitcher', () => {
  const mockInstance = {
    getCurrentMode: vi.fn(() => 'knowledgeBase'),
    switchTo: vi.fn(),
  };
  return {
    ContextSwitcher: vi.fn(() => mockInstance),
  };
});

// Mock StateManager
vi.mock('../state/persistence', () => {
  const mockInstance = {
    getActiveProject: vi.fn(() => null),
  };
  return {
    StateManager: vi.fn(() => mockInstance),
  };
});

describe('Knowledge+OpenCode Extension', () => {
  let vscode: any;

  beforeEach(async () => {
    // Reset mutable tracked state
    registeredCommands.length = 0;
    disposables.length = 0;
    vscode = await import('vscode');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

it('should activate and register all commands', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    // Verify all commands were registered with correct names
    const cmdCount = (vscode.commands.registerCommand as any).mock.calls.length;
    expect(cmdCount).toBeGreaterThanOrEqual(7);
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.newNote',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.createProject',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.toggleAIChat',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.switchContext',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.toggleSearch',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.syncProject',
      expect.any(Function)
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      'knowledgeOpencode.showGitChanges',
      expect.any(Function)
    );
  });

  it('should push command registration disposables to context.subscriptions', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    // Each command registration pushes disposables to subscriptions
    expect(context.subscriptions.length).toBeGreaterThanOrEqual(7);
  });

  it('should push each command registration disposable to context.subscriptions', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    // Each registration adds disposables to subscriptions
    expect(context.subscriptions.length).toBeGreaterThanOrEqual(7);
  });

  it('should execute newNote command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    // Find the newNote command callback and invoke it
    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const newNoteCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.newNote'
    );
    expect(newNoteCall).toBeDefined();

    const callback = newNoteCall[1];
    expect(() => callback()).not.toThrow();
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
      'Knowledge: New Note command executed'
    );
  });

  it('should execute createProject command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const createProjectCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.createProject'
    );
    expect(createProjectCall).toBeDefined();

    const callback = createProjectCall[1];
    expect(() => callback()).not.toThrow();
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
      'Knowledge: Create OpenCode Project from Note command executed'
    );
  });

  it('should execute toggleAIChat command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const toggleCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.toggleAIChat'
    );
    expect(toggleCall).toBeDefined();

    // toggleAIChat now calls aiChatPanel.show() — should not throw
    const callback = toggleCall[1];
    expect(() => callback()).not.toThrow();
  });

  it('should execute switchContext command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const switchCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.switchContext'
    );
    expect(switchCall).toBeDefined();

    // switchContext is now async — should not throw
    const callback = switchCall[1];
    expect(() => callback()).not.toThrow();
  });

  it('should execute syncProject command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const syncCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.syncProject'
    );
    expect(syncCall).toBeDefined();

    const callback = syncCall[1];
    expect(() => callback()).not.toThrow();
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
      'Knowledge: Sync Project executed'
    );
  });

  it('should execute showGitChanges command callback without error', async () => {
    const extension = await import('../extension');

    const context = new vscode.ExtensionContext();
    extension.activate(context);

    const registerCalls = (vscode.commands.registerCommand as any).mock.calls;
    const gitCall = registerCalls.find(
      ([cmd]: [string]) => cmd === 'knowledgeOpencode.showGitChanges'
    );
    expect(gitCall).toBeDefined();

    const callback = gitCall[1];
    expect(() => callback()).not.toThrow();
  });

  it('should provide deactivate function that does not throw', async () => {
    const extension = await import('../extension');

    expect(() => extension.deactivate()).not.toThrow();
  });
});
