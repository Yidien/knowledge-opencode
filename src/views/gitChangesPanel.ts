import * as vscode from 'vscode';
import * as path from 'path';
import { getRecentChanges, getDiff, type CommitChange } from '../git/changeTracker';
import { ErrorHandler } from '../utils/errorHandler';

/**
 * GitChangesPanel: manages the Git Changelog webview panel.
 *
 * - Creates a WebviewPanel showing recent git commits
 * - Timeline-style commit list with hash, message, date, file counts
 * - Expandable per-commit file diffs (green/red additions/deletions)
 * - "Open Diff" button → VS Code built-in diff editor
 * - Auto-refresh on new commit detection (polling)
 */
export class GitChangesPanel {
  private panel: vscode.WebviewPanel | undefined;
  private disposables: vscode.Disposable[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | undefined;
  private lastKnownHash: string | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {}

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Show or create the git changes panel.
   * If already open, reveals it.
   */
  show(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Two);
      return;
    }
    this.createPanel();
  }

  /**
   * Dispose of the panel and clean up resources.
   */
  dispose(): void {
    this.stopAutoRefresh();
    this.panel?.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }

  // -----------------------------------------------------------------------
  // Panel creation
  // -----------------------------------------------------------------------

  private createPanel(): void {
    this.panel = vscode.window.createWebviewPanel(
      'gitChangesPanel',
      'Git Changelog',
      vscode.ViewColumn.Two,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'git')),
        ],
      },
    );

    this.panel.webview.html = this.getHtml();

    // Handle messages from webview
    this.panel.webview.onDidReceiveMessage(
      (msg) => this.handleWebviewMessage(msg),
      null,
      this.disposables,
    );

    // Clean up on panel close
    this.panel.onDidDispose(
      () => {
        this.stopAutoRefresh();
        this.panel = undefined;
        this.disposables.forEach((d) => d.dispose());
        this.disposables = [];
      },
      null,
      this.disposables,
    );

    // Initial data load
    this.loadCommits();
    this.startAutoRefresh();
  }

  // -----------------------------------------------------------------------
  // HTML generation
  // -----------------------------------------------------------------------

  private getHtml(): string {
    if (!this.panel) return '';

    const webview = this.panel.webview;
    const htmlPath = path.join(this.context.extensionPath, 'dist', 'webviews', 'git', 'index.html');
    const styleUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'git', 'style.css')),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'git', 'main.js')),
    );

    // Read the HTML template and inject URIs
    const fs = require('fs');
    let html = fs.readFileSync(htmlPath, 'utf-8');
    html = html.replace('{{styleUri}}', styleUri.toString());
    html = html.replace('{{scriptUri}}', scriptUri.toString());

    return html;
  }

  // -----------------------------------------------------------------------
  // Message handling
  // -----------------------------------------------------------------------

  /**
   * Handle messages received from the webview.
   */
  private async handleWebviewMessage(msg: { type: string; payload?: any }): Promise<void> {
    switch (msg.type) {
      case 'REQUEST_COMMITS': {
        await this.loadCommits();
        break;
      }

      case 'REQUEST_COMMIT_DIFF': {
        const { hash } = msg.payload ?? {};
        if (!hash) return;
        await this.loadCommitDiff(hash);
        break;
      }

      case 'OPEN_DIFF': {
        const { hash, filePath } = msg.payload ?? {};
        if (!hash || !filePath) return;
        await this.openDiff(hash, filePath);
        break;
      }
    }
  }

  // -----------------------------------------------------------------------
  // Data loading
  // -----------------------------------------------------------------------

  /**
   * Load recent commits and send to webview.
   */
  private async loadCommits(): Promise<void> {
    const projectPath = this.getWorkspacePath();
    if (!projectPath) {
      this.sendToWebview('COMMITS_DATA', { commits: [] });
      return;
    }

    try {
      const commits = await getRecentChanges(projectPath, 20);

      // Track latest hash for auto-refresh detection
      if (commits.length > 0) {
        this.lastKnownHash = commits[0].hash;
      }

      this.sendToWebview('COMMITS_DATA', { commits });
    } catch (err) {
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      this.sendToWebview('COMMITS_ERROR', { message: handled.userMessage });
    }
  }

  /**
   * Load diff details for a specific commit and send to webview.
   */
  private async loadCommitDiff(hash: string): Promise<void> {
    const projectPath = this.getWorkspacePath();
    if (!projectPath) return;

    try {
      const diff = await getDiff(projectPath, hash);
      if (diff) {
        this.sendToWebview('COMMIT_DIFF_DATA', { hash, files: diff.files });
      } else {
        this.sendToWebview('COMMIT_DIFF_ERROR', { hash, message: 'Commit not found' });
      }
    } catch (err) {
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      this.sendToWebview('COMMIT_DIFF_ERROR', { hash, message: handled.userMessage });
    }
  }

  // -----------------------------------------------------------------------
  // Diff opening
  // -----------------------------------------------------------------------

  /**
   * Open VS Code's built-in diff editor for a file in a commit.
   * Uses the git: URI scheme to show file content at specific revisions.
   */
  private async openDiff(hash: string, filePath: string): Promise<void> {
    const projectPath = this.getWorkspacePath();
    if (!projectPath) return;

    const absolutePath = path.join(projectPath, filePath);

    // Left side: file content at parent commit (hash~1)
    const leftUri = vscode.Uri.parse(
      `git:${absolutePath}?${encodeURIComponent(JSON.stringify({ ref: `${hash}~1` }))}`,
    );

    // Right side: file content at this commit
    const rightUri = vscode.Uri.parse(
      `git:${absolutePath}?${encodeURIComponent(JSON.stringify({ ref: hash }))}`,
    );

    const shortHash = hash.slice(0, 7);
    const fileName = path.basename(filePath);
    const title = `${fileName} (${shortHash}~1 ↔ ${shortHash})`;

    try {
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
      // Fallback: try opening just the file at the commit
      vscode.window.showWarningMessage(`Could not open diff for ${filePath} at ${shortHash}`);
    }
  }

  // -----------------------------------------------------------------------
  // Auto-refresh
  // -----------------------------------------------------------------------

  /**
   * Start polling for new commits every 10 seconds.
   */
  private startAutoRefresh(): void {
    this.stopAutoRefresh();
    this.refreshTimer = setInterval(() => this.checkForNewCommits(), 10_000);
  }

  /**
   * Stop the auto-refresh timer.
   */
  private stopAutoRefresh(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = undefined;
    }
  }

  /**
   * Check if new commits have appeared and refresh if so.
   */
  private async checkForNewCommits(): Promise<void> {
    const projectPath = this.getWorkspacePath();
    if (!projectPath) return;

    try {
      const commits = await getRecentChanges(projectPath, 1);
      if (commits.length > 0 && commits[0].hash !== this.lastKnownHash) {
        this.lastKnownHash = commits[0].hash;
        await this.loadCommits();
      }
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
    }
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  /**
   * Get the workspace path for git operations.
   */
  private getWorkspacePath(): string | undefined {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
      return undefined;
    }
    return workspaceFolders[0].uri.fsPath;
  }

  /**
   * Send a typed message to the webview.
   */
  private sendToWebview(type: string, payload: any): void {
    if (this.panel) {
      this.panel.webview.postMessage({
        type,
        payload,
        id: `host_${Date.now()}`,
      });
    }
  }
}
