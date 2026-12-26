import * as vscode from 'vscode';
import { StateManager } from '../state/persistence';
import { AIChatPanel } from '../views/aiChatPanel';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * The two mutually-exclusive context modes.
 * - `knowledgeBase`   — KB tree, backlinks, AI chat, search
 * - `opencodeProject` — file explorer, build output, git changes
 */
export type ContextMode = 'knowledgeBase' | 'opencodeProject';

/**
 * Snapshot of the current editor/view state saved before a context switch.
 */
export interface ContextSnapshot {
  /** Which mode this snapshot belongs to. */
  mode: ContextMode;
  /** Active project id (null when in KB mode). */
  projectId: string | null;
  /** URIs of open editors at switch time. */
  openEditorUris: string[];
  /** Active editor URI at switch time. */
  activeEditorUri: string | null;
  /** Whether the AI chat stream was active (paused) at switch time. */
  wasStreaming: boolean;
  /** Scroll position line of the active editor (0-indexed). */
  scrollLine: number;
  /** Active note path (KB mode only). */
  activeNotePath: string | null;
  /** Timestamp when this snapshot was taken. */
  timestamp: number;
}

/**
 * History entry in the navigation stack.
 */
export interface HistoryEntry {
  snapshot: ContextSnapshot;
  action: 'switchTo' | 'back' | 'autoSwitch';
}

// ---------------------------------------------------------------------------
// Sidebar view IDs and right-panel view IDs
// ---------------------------------------------------------------------------

/** Sidebar panel IDs — controlled by show/hide per context. */
const SIDEBAR_KB_VIEWS = [
  'knowledgeOpencode.kbTree',
  'knowledgeOpencode.unifiedSidebar',
  'knowledgeOpencode.backlinksPanel',
];

const SIDEBAR_PROJECT_VIEWS = [
  // file explorer is built-in; nothing special to toggle
];

// ---------------------------------------------------------------------------
// ContextSwitcher
// ---------------------------------------------------------------------------

/**
 * ContextSwitcher — orchestrates switching between Knowledge Base mode
 * and OpenCode Project mode.
 *
 * Key behaviors:
 * - Saves full editor/view state before each switch
 * - Toggles sidebar panels per mode (show/hide, never dispose)
 * - Switches right panel between AI chat and build output
 * - Pauses/resumes AI chat stream across switches
 * - Maintains a navigation history stack for back/forward
 * - Auto-switches to KB mode if the active project is deleted
 */
export class ContextSwitcher {
  // ── State ────────────────────────────────────────────────────────────────

  private currentMode: ContextMode = 'knowledgeBase';
  private currentProjectId: string | null = null;

  /** Ordered history stack (most recent last). */
  private history: HistoryEntry[] = [];
  /** Index into history for forward navigation. -1 = at tip (no forward). */
  private historyIndex = -1;

  /**
   * Cached snapshot of KB state at the time we left KB mode.
   * Restored when switching back.
   */
  private kbRestoreSnapshot: ContextSnapshot | null = null;

  /** Whether AI streaming was paused (we need to resume on KB switch). */
  private aiStreamPaused = false;

  // ── Constructor ──────────────────────────────────────────────────────────

  constructor(
    private readonly stateManager: StateManager,
    private readonly aiChatPanel: AIChatPanel,
  ) {
    // Restore persisted mode on construction
    const savedMode = this.stateManager.getActiveMode();
    this.currentMode = savedMode ?? 'knowledgeBase';
    this.currentProjectId = this.stateManager.getActiveProject();
  }

  // ── Public: navigation ──────────────────────────────────────────────────

  /**
   * Switch to the given context mode.
   *
   * @param mode       Target mode to switch to.
   * @param projectId  Required when switching to `opencodeProject`.
   */
  async switchTo(mode: ContextMode, projectId?: string): Promise<void> {
    if (mode === this.currentMode) {
      // Already in this mode — no-op (but still update projectId if provided)
      if (mode === 'opencodeProject' && projectId && projectId !== this.currentProjectId) {
        this.switchProject(projectId);
      }
      return;
    }

    // --- 1. Take a snapshot of current state before switching --------
    // The snapshot records the mode we're ENTERING (destination).
    const prevMode = this.currentMode;
    const snapshot = await this.captureSnapshot(mode);

    // --- 2. Save KB state if leaving KB mode -------------------------------
    if (this.currentMode === 'knowledgeBase') {
      this.kbRestoreSnapshot = snapshot;
    }

    // --- 3. Validate project if switching to project mode ------------------
    if (mode === 'opencodeProject') {
      if (!projectId && !this.currentProjectId) {
        vscode.window.showWarningMessage('No OpenCode project specified.');
        return;
      }
      this.currentProjectId = projectId ?? this.currentProjectId;
      this.stateManager.setActiveProject(this.currentProjectId);
    }

    // --- 4. Pause AI stream if leaving KB mode -----------------------------
    if (this.currentMode === 'knowledgeBase' && mode === 'opencodeProject') {
      await this.pauseAiStream();
    }

    // --- 5. Switch sidebar panels ------------------------------------------
    if (mode === 'knowledgeBase') {
      await this.showKbSidebar();
    } else {
      // Hide KB-specific sidebars (webviews stay alive — just hidden)
      await this.hideKbSidebar();
    }

    // --- 6. Switch right panel ---------------------------------------------
    if (mode === 'knowledgeBase') {
      await this.showAiChatPanel();
      // Resume AI stream if it was paused
      if (this.aiStreamPaused) {
        await this.resumeAiStream();
      }
    } else {
      await this.showBuildOutput();
    }

    // --- 7. Restore state if switching back to KB --------------------------
    if (mode === 'knowledgeBase' && this.kbRestoreSnapshot) {
      await this.restoreSnapshot(this.kbRestoreSnapshot);
    }

    // --- 8. Push to history ------------------------------------------------
    this.pushHistory(snapshot, 'switchTo');

    // --- 9. Update mode and persist ----------------------------------------
    this.currentMode = mode;
    this.stateManager.setActiveMode(mode);

    // --- 10. Notify --------------------------------------------------------
    vscode.window.showInformationMessage(
      `Switched to ${mode === 'knowledgeBase' ? 'Knowledge Base' : 'OpenCode Project'} mode`
    );
  }

  /**
   * Navigate back in the context history stack.
   */
  async goBack(): Promise<void> {
    if (this.history.length === 0) {
      vscode.window.showInformationMessage('No previous context to go back to.');
      return;
    }

    // Get previous entry: history stores destination modes (where we went).
    // The last entry is where we ARE — go back to the one before that.
    const prevIndex = this.historyIndex < 0
      ? this.history.length - 2  // at tip → go one before tip (the previous destination)
      : this.historyIndex - 1;

    if (prevIndex < 0) {
      vscode.window.showInformationMessage('Already at the oldest context.');
      return;
    }

    const entry = this.history[prevIndex];

    // The snapshot mode is the mode we LEFT — that's our destination.
    const targetMode = entry.snapshot.mode;

    // Navigate without pushing to history again.
    // switchTo adds an entry — we pop it right after to keep history clean.
    // CRITICAL: reset historyIndex to -1 before switchTo so pushHistory
    // doesn't truncate the array (it does so when historyIndex is non-negative).
    this.historyIndex = -1;
    const historyLenBefore = this.history.length;
    this.currentMode = targetMode === 'knowledgeBase' ? 'opencodeProject' : 'knowledgeBase';
    await this.switchTo(targetMode, entry.snapshot.projectId ?? undefined);
    // Pop the extra entry that switchTo pushed
    if (this.history.length > historyLenBefore) {
      this.history.pop();
    }
    // Restore index to the entry we navigated to
    this.historyIndex = prevIndex;
  }

  /**
   * Navigate forward in the context history stack.
   */
  async goForward(): Promise<void> {
    if (this.history.length === 0) {
      vscode.window.showInformationMessage('No context history.');
      return;
    }

    const nextIndex = this.historyIndex < 0
      ? this.history.length
      : this.historyIndex + 1;
    if (nextIndex >= this.history.length) {
      vscode.window.showInformationMessage('Already at the newest context.');
      return;
    }

    const entry = this.history[nextIndex];

    // Force switch to the forward mode
    const nextMode = entry.snapshot.mode;
    // CRITICAL: reset historyIndex to -1 before switchTo so pushHistory
    // doesn't truncate the array (it does so when historyIndex is non-negative).
    this.historyIndex = -1;
    const historyLenBefore = this.history.length;
    this.currentMode = nextMode === 'knowledgeBase' ? 'opencodeProject' : 'knowledgeBase';
    await this.switchTo(nextMode, entry.snapshot.projectId ?? undefined);
    // Pop the extra entry that switchTo pushed
    if (this.history.length > historyLenBefore) {
      this.history.pop();
    }
    // Restore index to the entry we navigated to
    this.historyIndex = nextIndex;
  }

  /**
   * Return the currently active context mode.
   */
  getCurrentMode(): ContextMode {
    return this.currentMode;
  }

  /**
   * Return the current project ID (null if in KB mode).
   */
  getCurrentProjectId(): string | null {
    return this.currentProjectId;
  }

  /**
   * Return a read-only view of the navigation history.
   */
  getHistory(): readonly HistoryEntry[] {
    return this.history;
  }

  /**
   * Return the current history index (-1 = at tip).
   */
  getHistoryIndex(): number {
    return this.historyIndex;
  }

  /**
   * Handle a project deletion. If currently in Project mode for that project,
   * auto-switch to KB mode with a notifi cation.
   */
  async onProjectDeleted(projectId: string): Promise<void> {
    if (this.currentMode === 'opencodeProject' && this.currentProjectId === projectId) {
      vscode.window.showWarningMessage(
        `Project "${projectId}" has been deleted. Switching to Knowledge Base mode.`
      );
      await this.switchTo('knowledgeBase');
    }
  }

  // -------------------------------------------------------------------------
  // Private: state capture / restore
  // -------------------------------------------------------------------------

  /**
   * Capture the current editor/view state as a ContextSnapshot.
   *
   * @param mode The mode that this snapshot represents (the CURRENT mode before switch).
   */
  private async captureSnapshot(mode: ContextMode): Promise<ContextSnapshot> {
    const openEditorUris = vscode.window.visibleTextEditors
      .map((e) => e.document.uri.toString());

    const activeEditor = vscode.window.activeTextEditor;
    const activeEditorUri = activeEditor?.document.uri.toString() ?? null;
    const scrollLine = activeEditor?.visibleRanges[0]?.start.line ?? 0;

    // Determine active note (only relevant in KB mode)
    let activeNotePath: string | null = null;
    if (activeEditor && activeEditor.document.languageId === 'markdown') {
      activeNotePath = activeEditor.document.fileName;
    }

    return {
      mode,
      projectId: this.currentProjectId,
      openEditorUris,
      activeEditorUri,
      wasStreaming: this.aiStreamPaused,
      scrollLine,
      activeNotePath,
      timestamp: Date.now(),
    };
  }

  /**
   * Restore editor/view state from a snapshot.
   */
  private async restoreSnapshot(snapshot: ContextSnapshot): Promise<void> {
    // Re-open editors that were open
    for (const uriStr of snapshot.openEditorUris) {
      try {
        const uri = vscode.Uri.parse(uriStr);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
      } catch {
        // File may no longer exist — skip
      }
    }

    // Focus the previously active edito r
    if (snapshot.activeEditorUri) {
      try {
        const uri = vscode.Uri.parse(snapshot.activeEditorUri);
        const doc = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(doc, { preview: false });
        // Restore scroll position
        if (snapshot.scrollLine > 0) {
          const range = new vscode.Range(snapshot.scrollLine, 0, snapshot.scrollLine, 0);
          editor.revealRange(range, vscode.TextEditorRevealType.AtTop);
        }
      } catch {
        // Fall through
      }
    }
  }

  // -------------------------------------------------------------------------
  // Private: sidebar panel toggling
  // -------------------------------------------------------------------------

  /**
   * Show KB-specific sidebar views (tree, backlinks, unified sidebar).
   */
  private async showKbSidebar(): Promise<void> {
    for (const viewId of SIDEBAR_KB_VIEWS) {
      try {
        await vscode.commands.executeCommand(`${viewId}.focus`);
      } catch {
        // View may not be registered or visible — skip
      }
    }
  }

  /**
   * Hide KB-specific sidebar views.
   */
  private async hideKbSidebar(): Promise<void> {
    // VS Code sidebar views cannot be explicitly hidden via API,
    // but we can set their visibility context.
    // We use setContext to control when-clauses in package.json.
    await vscode.commands.executeCommand(
      'setContext',
      'knowledgeOpencode.mode',
      'opencodeProject',
    );
  }

  // -------------------------------------------------------------------------
  // Private: right panel switching
  // -------------------------------------------------------------------------

  /**
   * Show/highlight the AI Chat panel on the right side.
   */
  private async showAiChatPanel(): Promise<void> {
    this.aiChatPanel.show();
  }

  /**
   * Show build output panel on the right side.
   */
  private async showBuildOutput(): Promise<void> {
    // Focus the output channel for build output
    try {
      await vscode.commands.executeCommand('workbench.action.output.toggleOutput');
    } catch {
      // Output panel may not be available
    }
  }

  // -------------------------------------------------------------------------
  // Private: AI stream pause/resume
  // -------------------------------------------------------------------------

  /**
   * Pause the current AI chat stream.
   */
  private async pauseAiStream(): Promise<void> {
    this.aiStreamPaused = true;
    // The AI chat webview is retained (retainContextWhenHidden),
    // so we just need to flag the pause. The panel knows not to
    // receive new chunks via isStreaming flag in handleUserPrompt.
  }

  /**
   * Resume a paused AI chat stream.
   */
  private async resumeAiStream(): Promise<void> {
    this.aiStreamPaused = false;
    // If there were queued messages, they'd be processed here.
    // For now, clearing the flag is sufficient — the stream was
    // aborted gracefully.
  }

  // -------------------------------------------------------------------------
  // Private: project switching within project mode
  // -------------------------------------------------------------------------

  /**
   * Switch to a different project while staying in project mode.
   */
  private async switchProject(projectId: string): Promise<void> {
    this.currentProjectId = projectId;
    this.stateManager.setActiveProject(projectId);
  }

  // -------------------------------------------------------------------------
  // Private: history management
  // -------------------------------------------------------------------------

  /**
   * Push a snapshot to the history stack.
   */
  private pushHistory(snapshot: ContextSnapshot, action: HistoryEntry['action']): void {
    // If we're not at the tip (user did goBack), truncate forward history
    if (this.historyIndex >= 0 && this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }

    this.history.push({ snapshot, action });
    this.historyIndex = -1; // At tip

    // Cap history at 50 entries to prevent unbounded growth
    if (this.history.length > 50) {
      this.history = this.history.slice(-50);
    }
  }
}
