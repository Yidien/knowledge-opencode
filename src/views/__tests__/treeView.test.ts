import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as path from 'path';

// ---------------------------------------------------------------------------
// Mock vscode module
// ---------------------------------------------------------------------------

const mockFire = vi.fn();
const mockCreateTreeView = vi.fn(() => ({ dispose: vi.fn() }));
const mockShowTextDocument = vi.fn();
const mockShowInputBox = vi.fn();
const mockShowWarningMessage = vi.fn();
const mockShowInformationMessage = vi.fn();
const mockShowErrorMessage = vi.fn();
const mockRegisterCommand = vi.fn((_cmd: string, cb: (...args: any[]) => any) => ({
  dispose: vi.fn(),
  _callback: cb,
}));

vi.mock('vscode', () => {
  class TreeItem {
    label: string;
    collapsibleState: number;
    contextValue?: string;
    command?: any;
    iconPath?: any;
    constructor(label: string, collapsibleState: number) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  }

  class EventEmitter {
    fire = mockFire;
    event = vi.fn();
    dispose = vi.fn();
  }

  class ThemeIcon {
    constructor(public id: string) {}
  }

  const TreeItemCollapsibleState = {
    None: 0,
    Collapsed: 1,
    Expanded: 2,
  };

  return {
    default: {
      TreeItem,
      EventEmitter,
      ThemeIcon,
      TreeItemCollapsibleState,
      Uri: { file: (p: string) => ({ fsPath: p, scheme: 'file' }) },
      window: {
        createTreeView: mockCreateTreeView,
        showTextDocument: mockShowTextDocument,
        showInputBox: mockShowInputBox,
        showWarningMessage: mockShowWarningMessage,
        showInformationMessage: mockShowInformationMessage,
        showErrorMessage: mockShowErrorMessage,
      },
      commands: {
        registerCommand: mockRegisterCommand,
      },
    },
    TreeItem,
    EventEmitter,
    ThemeIcon,
    TreeItemCollapsibleState,
    Uri: { file: (p: string) => ({ fsPath: p, scheme: 'file' }) },
    window: {
      createTreeView: mockCreateTreeView,
      showTextDocument: mockShowTextDocument,
      showInputBox: mockShowInputBox,
      showWarningMessage: mockShowWarningMessage,
      showInformationMessage: mockShowInformationMessage,
      showErrorMessage: mockShowErrorMessage,
    },
    commands: {
      registerCommand: mockRegisterCommand,
    },
  };
});

// ---------------------------------------------------------------------------
// Mock fs module — in-memory filesystem
// ---------------------------------------------------------------------------

type DirentEntry = { name: string; isDirectory: () => boolean; isFile: () => boolean };

const fsStore = new Map<string, DirentEntry[]>();

function addDir(dirPath: string, entries: DirentEntry[]) {
  fsStore.set(dirPath, entries);
}

function makeDirent(name: string, isDir: boolean): DirentEntry {
  return {
    name,
    isDirectory: () => isDir,
    isFile: () => !isDir,
  };
}

vi.mock('fs', () => ({
  default: {
    readdirSync: vi.fn((dirPath: string, _opts?: any) => {
      return fsStore.get(dirPath) ?? [];
    }),
    writeFileSync: vi.fn(),
    mkdirSync: vi.fn(),
    rmSync: vi.fn(),
    renameSync: vi.fn(),
    existsSync: vi.fn((p: string) => fsStore.has(p)),
  },
  readdirSync: vi.fn((dirPath: string, _opts?: any) => {
    return fsStore.get(dirPath) ?? [];
  }),
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
  rmSync: vi.fn(),
  renameSync: vi.fn(),
  existsSync: vi.fn((p: string) => fsStore.has(p)),
}));

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const ROOT = '/kb';

function setupFs(layout: Record<string, DirentEntry[]>) {
  fsStore.clear();
  for (const [dir, entries] of Object.entries(layout)) {
    addDir(dir, entries);
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('KnowledgeBaseTreeProvider', () => {
  let KnowledgeBaseTreeProvider: typeof import('../treeView').KnowledgeBaseTreeProvider;
  let KnowledgeBaseTreeItem: typeof import('../treeView').KnowledgeBaseTreeItem;

  beforeEach(async () => {
    fsStore.clear();
    vi.clearAllMocks();

    // Dynamic import so mocks are in place
    const mod = await import('../treeView');
    KnowledgeBaseTreeProvider = mod.KnowledgeBaseTreeProvider;
    KnowledgeBaseTreeItem = mod.KnowledgeBaseTreeItem;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── Test 1: getChildren returns directories and .md files at root level ─────
  it('should return directories and .md files at root level', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('notes', true),
        makeDirent('readme.md', false),
        makeDirent('guide.md', false),
        makeDirent('image.png', false), // should be filtered out
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    expect(children).toHaveLength(3); // notes/ + readme.md + guide.md
    expect(children.map((c) => c.label)).toEqual(['notes', 'guide.md', 'readme.md']);
  });

  // ── Test 2: getChildren for a directory returns its contents ────────────────
  it('should return contents of a subdirectory when element is provided', async () => {
    setupFs({
      [ROOT]: [makeDirent('subfolder', true)],
      [path.join(ROOT, 'subfolder')]: [
        makeDirent('nested.md', false),
        makeDirent('deeper', true),
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const dirItem = new KnowledgeBaseTreeItem(
      'subfolder',
      1, // Collapsed
      true,
      path.join(ROOT, 'subfolder'),
    );

    const children = await provider.getChildren(dirItem);

    expect(children).toHaveLength(2);
    expect(children[0].label).toBe('deeper');
    expect(children[0].isDirectory).toBe(true);
    expect(children[1].label).toBe('nested.md');
    expect(children[1].isDirectory).toBe(false);
  });

  // ── Test 3: TreeItem has correct collapsibleState for dirs vs files ─────────
  it('should set Collapsed for directories and None for files', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('my-folder', true),
        makeDirent('note.md', false),
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    const folder = children.find((c) => c.label === 'my-folder')!;
    const file = children.find((c) => c.label === 'note.md')!;

    // TreeItemCollapsibleState.Collapsed = 1, None = 0
    expect(folder.collapsibleState).toBe(1);
    expect(file.collapsibleState).toBe(0);
  });

  // ── Test 4: Click tree item opens file in editor ───────────────────────────
  it('should assign openFile command to .md file tree items', async () => {
    setupFs({
      [ROOT]: [makeDirent('click-me.md', false)],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();
    const fileItem = children[0];

    expect(fileItem.command).toBeDefined();
    expect(fileItem.command!.command).toBe('knowledgeOpencode.openFile');
    expect(fileItem.command!.arguments).toEqual([
      { fsPath: path.join(ROOT, 'click-me.md'), scheme: 'file' },
    ]);
  });

  // ── Test 5: Empty directory returns no children ─────────────────────────────
  it('should return empty array for an empty directory', async () => {
    setupFs({
      [ROOT]: [],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    expect(children).toEqual([]);
  });

  // ── Test 6: Directory with no .md files returns only subdirectories ─────────
  it('should return only subdirectories when no .md files exist', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('folder-a', true),
        makeDirent('folder-b', true),
        makeDirent('readme.txt', false), // not .md, should be filtered
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    expect(children).toHaveLength(2);
    expect(children.every((c) => c.isDirectory)).toBe(true);
    expect(children.map((c) => c.label)).toEqual(['folder-a', 'folder-b']);
  });

  // ── Test 7: Refresh triggers onDidChangeTreeData event ──────────────────────
  it('should fire onDidChangeTreeData when refresh() is called', () => {
    // We need to listen on the real event; mock EventEmitter.fire tracks calls
    const provider = new KnowledgeBaseTreeProvider(ROOT);

    provider.refresh();

    expect(mockFire).toHaveBeenCalledTimes(1);
    expect(mockFire).toHaveBeenCalledWith(undefined);
  });

  // ── Test 8: TreeItem has correct filePath for .md files ─────────────────────
  it('should set filePath on tree items matching the full filesystem path', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('archive', true),
        makeDirent('index.md', false),
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    const folder = children.find((c) => c.label === 'archive')!;
    const file = children.find((c) => c.label === 'index.md')!;

    expect(folder.filePath).toBe(path.join(ROOT, 'archive'));
    expect(file.filePath).toBe(path.join(ROOT, 'index.md'));
  });

  // ── Test 9 (bonus): Hidden entries are excluded ─────────────────────────────
  it('should exclude hidden entries (starting with .)', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('.hidden', true),
        makeDirent('.gitignore', false),
        makeDirent('visible.md', false),
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    expect(children).toHaveLength(1);
    expect(children[0].label).toBe('visible.md');
  });

  // ── Test 10 (bonus): Folders sort before files ──────────────────────────────
  it('should sort folders before files regardless of alphabetical order', async () => {
    setupFs({
      [ROOT]: [
        makeDirent('zebra.md', false),
        makeDirent('alpha', true),
        makeDirent('beta.md', false),
      ],
    });

    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const children = await provider.getChildren();

    // alpha (dir) should come first, then beta.md, then zebra.md
    expect(children[0].label).toBe('alpha');
    expect(children[0].isDirectory).toBe(true);
    expect(children[1].label).toBe('beta.md');
    expect(children[2].label).toBe('zebra.md');
  });

  // ── Test 11 (bonus): getTreeItem returns the element itself ─────────────────
  it('should return the same element from getTreeItem', async () => {
    const provider = new KnowledgeBaseTreeProvider(ROOT);
    const item = new KnowledgeBaseTreeItem(
      'test.md',
      0, // None
      false,
      `${ROOT}/test.md`,
    );

    const result = provider.getTreeItem(item);
    expect(result).toBe(item);
  });
});

describe('registerTreeView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should register tree view and all context menu commands', async () => {
    const mod = await import('../treeView');
    const mockContext = {
      subscriptions: [] as any[],
    } as any;

    mod.registerTreeView(mockContext, '/kb');

    // createTreeView should have been called
    expect(mockCreateTreeView).toHaveBeenCalledWith('knowledgeOpencode.kbTree', expect.any(Object));

    // 6 commands: openFile + 5 context menu items
    const registeredCmds = mockRegisterCommand.mock.calls.map((c: any[]) => c[0]);
    expect(registeredCmds).toContain('knowledgeOpencode.openFile');
    expect(registeredCmds).toContain('knowledgeOpencode.kbTree.newNote');
    expect(registeredCmds).toContain('knowledgeOpencode.kbTree.newFolder');
    expect(registeredCmds).toContain('knowledgeOpencode.kbTree.delete');
    expect(registeredCmds).toContain('knowledgeOpencode.kbTree.rename');
    expect(registeredCmds).toContain('knowledgeOpencode.kbTree.linkToOpenCode');
  });
});
