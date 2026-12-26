import * as vscode from 'vscode';
import * as path from 'path';
import { LinkGraph } from '../engine/linkGraph';
import { OpenCodeClient } from '../opencode/client';
import { extractFrontmatter } from '../engine/frontmatter';
import { ErrorHandler } from '../utils/errorHandler';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Contextual state of the currently viewed note. */
export type SidebarContext = 'linked' | 'unlinked' | 'unknown';

/** Status badge data rendered in the sidebar footer. */
export interface StatusBadge {
  /** VS Code codicon id (without the `codicon-` prefix). */
  icon: string;
  /** Human-readable status label. */
  label: string;
  /** Completion progress 0-100. */
  progress: number;
  /** Name of the linked OpenCode project. */
  projectName: string;
}

/** Full data payload pushed to the webview on every editor change. */
export interface SidebarUpdate {
  context: SidebarContext;
  noteTitle: string;
  status: StatusBadge | null;
  backlinkCount: number;
}

// ---------------------------------------------------------------------------
// UnifiedSidebarProvider
// ---------------------------------------------------------------------------

/**
 * Unified sidebar webview that composes:
 *  - Knowledge base tree context (via LinkGraph queries)
 *  - Backlinks count for the active note
 *  - OpenCode project status indicator with progress bar
 *
 * Registered as `knowledgeOpencode.unifiedSidebar` in package.json.
 */
export class UnifiedSidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'knowledgeOpencode.unifiedSidebar';

  private webviewView: vscode.WebviewView | undefined;
  private disposables: vscode.Disposable[] = [];
  private currentContext: SidebarContext = 'unknown';

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly linkGraph: LinkGraph,
    private readonly openCodeClient: OpenCodeClient,
  ) {}

  // -------------------------------------------------------------------------
  // WebviewViewProvider
  // -------------------------------------------------------------------------

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.webviewView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    // Handle messages from the webview
    webviewView.webview.onDidReceiveMessage(
      (msg: { type: string; payload?: unknown }) => {
        this.handleWebviewMessage(msg);
      },
      undefined,
      this.disposables,
    );

    // Listen for active editor changes
    vscode.window.onDidChangeActiveTextEditor(
      (editor) => {
        if (editor) {
          this.updateForEditor(editor);
        }
      },
      undefined,
      this.disposables,
    );

    // Initial update for the currently active editor
    if (vscode.window.activeTextEditor) {
      this.updateForEditor(vscode.window.activeTextEditor);
    }

    // Clean up when the view is disposed
    webviewView.onDidDispose(
      () => {
        this.disposables.forEach((d) => d.dispose());
        this.disposables = [];
        this.webviewView = undefined;
      },
      undefined,
      this.disposables,
    );
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Determine the sidebar context for a given note path.
   *
   * - `'linked'`   — the note has at least one inbound backlink
   * - `'unlinked'` — the note exists but has no inbound backlinks
   */
  detectNoteContext(notePath: string): SidebarContext {
    const backlinks = this.linkGraph.getBacklinks(notePath);
    return backlinks.length > 0 ? 'linked' : 'unlinked';
  }

  /**
   * Map a raw status string + progress to a {@link StatusBadge}.
   */
  getStatusBadge(
    status: string,
    progress: number,
    projectName: string,
  ): StatusBadge {
    let icon: string;
    let label: string;

    switch (status) {
      case 'planning':
        icon = 'lightbulb';
        label = 'Planning';
        break;
      case 'building':
        icon = 'gear~spin';
        label = 'Building';
        break;
      case 'reviewing':
        icon = 'eye';
        label = 'Reviewing';
        break;
      case 'done':
        icon = 'check-all';
        label = 'Done';
        break;
      default:
        icon = 'question';
        label = 'Unknown';
        break;
    }

    return { icon, label, progress, projectName };
  }

  /**
   * Refresh the sidebar for the currently active editor.
   */
  refresh(): void {
    if (vscode.window.activeTextEditor) {
      this.updateForEditor(vscode.window.activeTextEditor);
    }
  }

  /**
   * Returns the current sidebar context.
   */
  getCurrentContext(): SidebarContext {
    return this.currentContext;
  }

  /**
   * Dispose all listeners and release resources.
   */
  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.webviewView = undefined;
  }

  // -------------------------------------------------------------------------
  // Internal — editor → webview data flow
  // -------------------------------------------------------------------------

  /**
   * Query data for the active editor and push an update to the webview.
   */
  async updateForEditor(editor: vscode.TextEditor): Promise<void> {
    const doc = editor.document;

    if (doc.languageId !== 'markdown' || !doc.fileName.endsWith('.md')) {
      this.currentContext = 'unknown';
      this.sendUpdate({
        context: 'unknown',
        noteTitle: '',
        status: null,
        backlinkCount: 0,
      });
      return;
    }

    const notePath = doc.fileName;
    const noteTitle = this.extractTitle(doc);
    const context = this.detectNoteContext(notePath);
    const backlinks = this.linkGraph.getBacklinks(notePath);

    let status: StatusBadge | null = null;

    if (context === 'linked') {
      try {
        const projectStatus = await this.openCodeClient.getProjectStatus(
          notePath,
        );
        status = this.getStatusBadge(
          projectStatus.status,
          projectStatus.progress,
          path.basename(path.dirname(notePath)),
        );
      } catch (err) {
        ErrorHandler.logError(ErrorHandler.handle(err));
        status = this.getStatusBadge('unknown', 0, '');
      }
    }

    this.currentContext = context;
    this.sendUpdate({
      context,
      noteTitle,
      status,
      backlinkCount: backlinks.length,
    });
  }

  // -------------------------------------------------------------------------
  // Internal — webview → host message handling
  // -------------------------------------------------------------------------

  private handleWebviewMessage(msg: { type: string; payload?: unknown }): void {
    switch (msg.type) {
      case 'SWITCH_CONTEXT':
        vscode.commands.executeCommand('knowledgeOpencode.switchContext');
        break;
      case 'LINK_TO_PROJECT':
        vscode.commands.executeCommand(
          'knowledgeOpencode.kbTree.linkToOpenCode',
        );
        break;
      case 'NEW_NOTE':
        vscode.commands.executeCommand('knowledgeOpencode.newNote');
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Internal — helpers
  // -------------------------------------------------------------------------

  private sendUpdate(update: SidebarUpdate): void {
    if (this.webviewView) {
      this.webviewView.webview.postMessage({
        type: 'SIDEBAR_UPDATE',
        payload: update,
      });
    }
  }

  /**
   * Extract a display title from the document:
   * 1. frontmatter title, 2. first heading, 3. filename
   */
  private extractTitle(doc: vscode.TextDocument): string {
    const content = doc.getText();
    const fm = extractFrontmatter(content);
    if (fm?.title) {
      return fm.title;
    }
    const headingMatch = content.match(/^#\s+(.+)$/m);
    if (headingMatch) {
      return headingMatch[1].trim();
    }
    return path.basename(doc.fileName, '.md');
  }

  // -------------------------------------------------------------------------
  // HTML generation
  // -------------------------------------------------------------------------

  private getHtml(webview: vscode.Webview): string {
    const nonce = getNonce();

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none';
                 style-src ${webview.cspSource} 'unsafe-inline';
                 script-src 'nonce-${nonce}';" />
  <title>Unified Sidebar</title>
  <style>
    /* ── Reset ─────────────────────────────────────────────────────────── */
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--vscode-font-family, system-ui, sans-serif);
      font-size: var(--vscode-font-size, 13px);
      color: var(--vscode-foreground, #cccccc);
      background: var(--vscode-sideBar-background, #252526);
      padding: 0;
      overflow-y: auto;
    }

    /* ── Header ────────────────────────────────────────────────────────── */
    .sidebar-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent);
    }
    .sidebar-title {
      font-weight: 700;
      font-size: 1.05em;
      letter-spacing: -0.01em;
    }
    .new-note-btn {
      background: transparent;
      border: none;
      color: var(--vscode-textLink-foreground, #3794ff);
      cursor: pointer;
      font-size: 1.1em;
      padding: 2px 6px;
      border-radius: 3px;
      transition: background 0.12s ease;
    }
    .new-note-btn:hover {
      background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.08));
    }

    /* ── Section headings ──────────────────────────────────────────────── */
    .section-heading {
      font-size: 0.8em;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--vscode-sideBarSectionHeader-foreground, #999999);
      padding: 10px 12px 4px;
    }

    /* ── Status Section ────────────────────────────────────────────────── */
    .status-section { padding: 0 0 4px; }

    .status-badge {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      margin: 0 4px;
      border-radius: 4px;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .status-badge:hover {
      background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.06));
    }
    .status-icon { font-size: 1.3em; }
    .status-label { font-weight: 600; font-size: 0.95em; }
    .status-project {
      font-size: 0.8em;
      color: var(--vscode-descriptionForeground, #999999);
      margin-top: 1px;
    }

    /* ── Progress bar ──────────────────────────────────────────────────── */
    .progress-track {
      margin: 6px 12px 0;
      height: 3px;
      background: var(--vscode-widget-shadow, rgba(0,0,0,0.3));
      border-radius: 2px;
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      background: var(--vscode-progressBar-background, #0e70c0);
      border-radius: 2px;
      transition: width 0.35s ease;
    }

    /* ── Backlinks info ────────────────────────────────────────────────── */
    .backlinks-info {
      padding: 6px 12px;
      font-size: 0.9em;
      color: var(--vscode-descriptionForeground, #999999);
    }
    .backlinks-info strong {
      color: var(--vscode-foreground, #cccccc);
    }

    /* ── Unlinked prompt ───────────────────────────────────────────────── */
    .context-prompt {
      text-align: center;
      padding: 20px 12px;
      color: var(--vscode-descriptionForeground, #999999);
    }
    .context-prompt p { margin-bottom: 10px; line-height: 1.5; }
    .link-btn {
      display: inline-block;
      padding: 5px 14px;
      border: 1px solid var(--vscode-textLink-foreground, #3794ff);
      border-radius: 3px;
      background: transparent;
      color: var(--vscode-textLink-foreground, #3794ff);
      cursor: pointer;
      font-size: 0.9em;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .link-btn:hover {
      background: var(--vscode-textLink-foreground, #3794ff);
      color: var(--vscode-button-foreground, #ffffff);
    }

    /* ── Empty state ───────────────────────────────────────────────────── */
    .empty-state {
      text-align: center;
      padding: 32px 12px;
      color: var(--vscode-descriptionForeground, #999999);
      font-style: italic;
      line-height: 1.5;
    }

    /* ── Visibility ────────────────────────────────────────────────────── */
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div id="root">
    <!-- Header -->
    <div class="sidebar-header">
      <span class="sidebar-title">Knowledge+OpenCode</span>
      <button class="new-note-btn" id="new-note-btn" title="New Note">
        <i class="codicon codicon-new-file"></i>
      </button>
    </div>

    <!-- Project Status (shown when linked) -->
    <div id="status-section" class="status-section hidden">
      <div class="section-heading">Project Status</div>
      <div class="status-badge" id="status-badge" title="Click to switch context">
        <i class="status-icon codicon" id="status-icon"></i>
        <div>
          <div class="status-label" id="status-label"></div>
          <div class="status-project" id="status-project"></div>
        </div>
      </div>
      <div class="progress-track">
        <div class="progress-fill" id="progress-bar" style="width: 0%"></div>
      </div>
    </div>

    <!-- Backlinks info (shown when linked) -->
    <div id="linked-context" class="hidden">
      <div class="section-heading">Backlinks</div>
      <div class="backlinks-info" id="backlinks-count"></div>
    </div>

    <!-- Unlinked prompt -->
    <div id="unlinked-context" class="hidden">
      <div class="context-prompt">
        <p>This note is not linked to any OpenCode project.</p>
        <button class="link-btn" id="link-btn">Link to Project</button>
      </div>
    </div>

    <!-- Empty state (no markdown open) -->
    <div id="empty-state" class="empty-state">
      Open a markdown note to see project status and backlinks.
    </div>
  </div>

  <script nonce="${nonce}">
    (function() {
      var vscode = acquireVsCodeApi();

      // DOM refs
      var statusSection   = document.getElementById('status-section');
      var statusBadge     = document.getElementById('status-badge');
      var statusIcon      = document.getElementById('status-icon');
      var statusLabel     = document.getElementById('status-label');
      var statusProject   = document.getElementById('status-project');
      var progressBar     = document.getElementById('progress-bar');
      var linkedContext    = document.getElementById('linked-context');
      var backlinksCount  = document.getElementById('backlinks-count');
      var unlinkedContext  = document.getElementById('unlinked-context');
      var emptyState      = document.getElementById('empty-state');
      var newNoteBtn      = document.getElementById('new-note-btn');
      var linkBtn         = document.getElementById('link-btn');

      // Actions
      newNoteBtn.addEventListener('click', function() {
        vscode.postMessage({ type: 'NEW_NOTE' });
      });
      linkBtn.addEventListener('click', function() {
        vscode.postMessage({ type: 'LINK_TO_PROJECT' });
      });
      statusBadge.addEventListener('click', function() {
        vscode.postMessage({ type: 'SWITCH_CONTEXT' });
      });

      // Message handler
      window.addEventListener('message', function(event) {
        var msg = event.data;
        if (!msg || msg.type !== 'SIDEBAR_UPDATE') return;

        var d = msg.payload;

        // Reset all sections
        statusSection.classList.add('hidden');
        linkedContext.classList.add('hidden');
        unlinkedContext.classList.add('hidden');
        emptyState.classList.add('hidden');

        if (d.context === 'unknown') {
          emptyState.classList.remove('hidden');
          return;
        }

        // Status badge (shown for both linked & unlinked when status exists)
        if (d.status) {
          statusSection.classList.remove('hidden');
          statusIcon.className = 'status-icon codicon codicon-' + d.status.icon;
          statusLabel.textContent = d.status.label;
          statusProject.textContent = d.status.projectName || 'OpenCode Project';
          progressBar.style.width = d.status.progress + '%';
        }

        if (d.context === 'linked') {
          linkedContext.classList.remove('hidden');
          backlinksCount.innerHTML =
            '<strong>' + d.backlinkCount + '</strong> note(s) link to this page';
        } else if (d.context === 'unlinked') {
          unlinkedContext.classList.remove('hidden');
        }
      });
    })();
  </script>
</body>
</html>`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getNonce(): string {
  let text = '';
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
