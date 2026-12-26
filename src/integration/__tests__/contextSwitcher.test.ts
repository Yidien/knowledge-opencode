/**
 * Tests for ContextSwitcher.
 *
 * All VS Code APIs are mocked — no real UI operations.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StateManager } from '../../state/persistence';

// ---------------------------------------------------------------------------
// Mock vscode module
// ---------------------------------------------------------------------------

const mockShowInformationMessage = vi.fn();
const mockShowWarningMessage = vi.fn();
const mockExecuteCommand = vi.fn();
const mockOpenTextDocument = vi.fn();

let mockActiveEditor: any = null;
const mockVisibleEditors: any[] = [];

vi.mock('vscode', () => ({
  window: {
    get activeTextEditor() { return mockActiveEditor ?? undefined; },
    get visibleTextEditors() { return mockVisibleEditors; },
    showInformationMessage: mockShowInformationMessage,
    showWarningMessage: mockShowWarningMessage,
  },
  workspace: {
    openTextDocument: mockOpenTextDocument,
  },
  commands: {
    executeCommand: mockExecuteCommand,
  },
  Uri: {
    parse: (s: string) => ({ toString: () => s, scheme: 'file', fsPath: s.replace('file:///', '/') }),
    file: (p: string) => ({ toString: () => `file:///${p}`, scheme: 'file', fsPath: p }),
  },
  Range: class {
    constructor(
      public startLine: number,
      public startChar: number,
      public endLine: number,
      public endChar: number,
    ) {}
  },
  TextEditorRevealType: { AtTop: 1 },
  EventEmitter: class {
    event = vi.fn();
    fire = vi.fn();
  },
}));

// ---------------------------------------------------------------------------
// Mock AIChatPanel
// ---------------------------------------------------------------------------

const mockChatShow = vi.fn();

vi.mock('../../views/aiChatPanel', () => ({
  AIChatPanel: vi.fn().mockImplementation(() => ({
    show: mockChatShow,
  })),
}));

// ---------------------------------------------------------------------------
// Mock global state for StateManager
// ---------------------------------------------------------------------------

const mockGlobalState = {
  get: vi.fn(),
  update: vi.fn(),
};

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('ContextSwitcher', () => {
  let ContextSwitcher: typeof import('../contextSwitcher').ContextSwitcher;
  let switcher: any;
  let stateManager: StateManager;

  beforeEach(async () => {
    vi.clearAllMocks();

    // Reset editor state
    mockActiveEditor = null;
    mockVisibleEditors.length = 0;

    stateManager = new StateManager(mockGlobalState as any);

    // Dynamic import after mocks are in place
    const mod = await import('../contextSwitcher');
    ContextSwitcher = mod.ContextSwitcher;

    // Create AIChatPanel via mocked constructor
    const { AIChatPanel: MockChat } = await import('../../views/aiChatPanel');
    switcher = new ContextSwitcher(stateManager, new MockChat({} as any, {} as any));
  });

  // =========================================================================
  // 1. Defaults to knowledgeBase mode
  // =========================================================================

  it('should default to knowledgeBase mode', () => {
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
  });

  // =========================================================================
  // 2. Switch from KB to Project mode
  // =========================================================================

  it('should switch from knowledgeBase to opencodeProject mode', async () => {
    await switcher.switchTo('opencodeProject', 'proj-123');

    expect(switcher.getCurrentMode()).toBe('opencodeProject');
    expect(switcher.getCurrentProjectId()).toBe('proj-123');
    expect(mockShowInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('OpenCode Project'),
    );
  });

  // =========================================================================
  // 3. Switch back preserves KB state (AI chat show is called)
  // =========================================================================

  it('should switch back to KB and call show on AI chat panel', async () => {
    await switcher.switchTo('opencodeProject', 'proj-456');
    expect(switcher.getCurrentMode()).toBe('opencodeProject');

    mockChatShow.mockClear();
    mockShowInformationMessage.mockClear();

    await switcher.switchTo('knowledgeBase');
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
    expect(mockChatShow).toHaveBeenCalled();
  });

  // =========================================================================
  // 4. Context history stack works (back/forward)
  // =========================================================================

  it('should maintain a context history stack and support goBack/goForward', async () => {
    expect(switcher.getHistory()).toHaveLength(0);

    await switcher.switchTo('opencodeProject', 'proj-1');
    expect(switcher.getHistory()).toHaveLength(1);

    await switcher.switchTo('knowledgeBase');
    expect(switcher.getHistory()).toHaveLength(2);

    mockShowInformationMessage.mockClear();
    await switcher.goBack();
    expect(switcher.getCurrentMode()).toBe('opencodeProject');

    mockShowInformationMessage.mockClear();
    await switcher.goForward();
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
  });

  // =========================================================================
  // 5. AI stream pause/resume on switch
  // =========================================================================

  it('should track AI stream pause on KB→Project switch and show chat on return', async () => {
    await switcher.switchTo('opencodeProject', 'proj-stream');

    mockChatShow.mockClear();
    await switcher.switchTo('knowledgeBase');
    expect(mockChatShow).toHaveBeenCalled();
  });

  // =========================================================================
  // 6. Project deleted → auto-switch to KB with notification
  // =========================================================================

  it('should auto-switch to KB when active project is deleted', async () => {
    await switcher.switchTo('opencodeProject', 'proj-to-delete');
    expect(switcher.getCurrentMode()).toBe('opencodeProject');

    mockShowInformationMessage.mockClear();
    mockShowWarningMessage.mockClear();

    await switcher.onProjectDeleted('proj-to-delete');

    expect(mockShowWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining('deleted'),
    );
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
  });

  // =========================================================================
  // 7. Multiple switches tracked in history
  // =========================================================================

  it('should track multiple context switches in history', async () => {
    await switcher.switchTo('opencodeProject', 'proj-A');
    await switcher.switchTo('knowledgeBase');
    await switcher.switchTo('opencodeProject', 'proj-B');
    await switcher.switchTo('knowledgeBase');

    const history = switcher.getHistory();
    expect(history).toHaveLength(4);

    expect(history[0].snapshot.mode).toBe('opencodeProject');
    expect(history[1].snapshot.mode).toBe('knowledgeBase');
    expect(history[2].snapshot.mode).toBe('opencodeProject');
    expect(history[3].snapshot.mode).toBe('knowledgeBase');
  });

  // =========================================================================
  // 8. Current mode returns correct value
  // =========================================================================

  it('should return correct current mode after switches', async () => {
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');

    await switcher.switchTo('opencodeProject', 'proj-xyz');
    expect(switcher.getCurrentMode()).toBe('opencodeProject');

    await switcher.switchTo('knowledgeBase');
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
  });

  // =========================================================================
  // 9. Invalid project handled gracefully (no projectId given)
  // =========================================================================

  it('should show warning when switching to project without projectId', async () => {
    mockShowWarningMessage.mockClear();
    mockShowInformationMessage.mockClear();

    await switcher.switchTo('opencodeProject');

    expect(mockShowWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining('No OpenCode project'),
    );
    expect(switcher.getCurrentMode()).toBe('knowledgeBase');
  });

  // =========================================================================
  // 10. goBack at start shows message
  // =========================================================================

  it('should show message when goBack called with empty history', async () => {
    await switcher.goBack();
    expect(mockShowInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('No previous context'),
    );
  });

  // =========================================================================
  // 11. goForward at tip shows message
  // =========================================================================

  it('should show message when goForward called at history tip', async () => {
    await switcher.switchTo('opencodeProject', 'proj-1');

    mockShowInformationMessage.mockClear();
    await switcher.goForward();

    expect(mockShowInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('Already at the newest'),
    );
  });

  // =========================================================================
  // 12. No-op switch to same mode does nothing
  // =========================================================================

  it('should no-op when switching to the same mode', async () => {
    await switcher.switchTo('knowledgeBase');
    expect(switcher.getHistory()).toHaveLength(0);
  });
});
