import * as vscode from 'vscode';
import * as path from 'path';
import { LinkGraph } from '../engine/linkGraph';
import { extractFrontmatter } from '../engine/frontmatter';
import { WebviewMessageType } from '../types/webview';
import type { Backlink, GraphNode } from '../types/graph';

/**
 * BacklinksPanel: sidebar WebviewView showing inbound backlinks
 * for the currently active markdown note.
 *
 * Registered as `knowledgeOpencode.backlinksPanel` in package.json.
 */
export class BacklinksPanel implements vscode.WebviewViewProvider {
  public static readonly viewType = 'knowledgeOpencode.backlinksPanel';

  private webviewView: vscode.WebviewView | undefined;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly linkGraph: LinkGraph,
  ) {}

  // ---------------------------------------------------------------------------
  // WebviewViewProvider
  // ---------------------------------------------------------------------------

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

    // Listen for messages from the webview
    webviewView.webview.onDidReceiveMessage(
      (msg: { type: string; payload: any }) => {
        this.handleWebviewMessage(msg);
      },
      undefined,
      this.disposables,
    );

    // Listen for active editor changes
    const editorListener = vscode.window.onDidChangeActiveTextEditor(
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

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Refresh backlinks for the current active editor. */
  refresh(): void {
    if (vscode.window.activeTextEditor) {
      this.updateForEditor(vscode.window.activeTextEditor);
    }
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  /**
   * Query backlinks for the active editor's file and send data to the webview.
   */
  private async updateForEditor(editor: vscode.TextEditor): Promise<void> {
    const doc = editor.document;
    if (doc.languageId !== 'markdown' || !doc.fileName.endsWith('.md')) {
      this.sendEmpty();
      return;
    }

    const noteId = doc.fileName;
    const title = this.extractTitle(doc);
    const tags = await this.extractTags(doc);
    const backlinks = this.linkGraph.getBacklinks(noteId);
    const ghosts = this.findGhostLinks(noteId);

    this.sendToWebview({
      type: WebviewMessageType.BACKLINK_DATA,
      payload: {
        title,
        tags,
        backlinks: backlinks.map((bl) => ({
          source: this.linkGraph.getNodeTitle(bl.source) ?? bl.source,
          sourceId: bl.source,
          context: bl.context,
        })),
        ghosts: ghosts.map((g) => ({
          id: g.id,
          title: g.title,
        })),
      },
    });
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
    // First heading
    const headingMatch = content.match(/^#\s+(.+)$/m);
    if (headingMatch) {
      return headingMatch[1].trim();
    }
    // Fallback: filename without extension
    return path.basename(doc.fileName, '.md');
  }

  /**
   * Extract tags from frontmatter.
   */
  private async extractTags(doc: vscode.TextDocument): Promise<string[]> {
    const content = doc.getText();
    const fm = extractFrontmatter(content);
    return fm?.tags ?? [];
  }

  /**
   * Find ghost nodes that are linked TO this note (i.e., the current note
   * references them, but they don't exist as real notes).
   * These are "dangling" links the user might want to create.
   */
  private findGhostLinks(noteId: string): GraphNode[] {
    // Ghosts are targets referenced by links that aren't real notes.
    // We want ghosts that this note links TO.
    const outbound = this.linkGraph.getOutboundLinks(noteId);
    const ghosts: GraphNode[] = [];
    for (const link of outbound) {
      if (!this.linkGraph.hasNode(link.target)) {
        ghosts.push({
          id: link.target,
          title: link.displayText || link.target,
          isGhost: true,
        });
      }
    }
    return ghosts;
  }

  /**
   * Send a message to the webview, or queue if not ready.
   */
  private sendToWebview(msg: { type: string; payload: any }): void {
    if (this.webviewView) {
      this.webviewView.webview.postMessage(msg);
    }
  }

  /**
   * Send empty state to the webview (no active markdown file).
   */
  private sendEmpty(): void {
    this.sendToWebview({
      type: WebviewMessageType.BACKLINK_DATA,
      payload: {
        title: '',
        tags: [],
        backlinks: [],
        ghosts: [],
      },
    });
  }

  /**
   * Handle messages received from the webview.
   */
  private handleWebviewMessage(msg: { type: string; payload: any }): void {
    switch (msg.type) {
      case WebviewMessageType.NAVIGATE: {
        // payload: { sourceId: string }
        const filePath = msg.payload?.sourceId;
        if (filePath) {
          vscode.commands.executeCommand('vscode.open', vscode.Uri.file(filePath));
        }
        break;
      }
      case WebviewMessageType.CREATE_NOTE: {
        // payload: { noteId: string }
        const noteId = msg.payload?.noteId;
        if (noteId) {
          vscode.commands.executeCommand('knowledgeOpencode.newNote', noteId);
        }
        break;
      }
    }
  }

  /**
   * Build the full HTML for the webview.
   */
  private getHtml(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webviews', 'backlinks', 'style.css'),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webviews', 'backlinks', 'main.js'),
    );

    const nonce = getNonce();

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>Backlinks</title>
</head>
<body>
  <div id="root">
    <div id="note-header">
      <h2 id="note-title"></h2>
      <div id="note-tags"></div>
    </div>
    <div id="backlinks-section">
      <h3 class="section-heading">Backlinks</h3>
      <ul id="backlinks-list"></ul>
    </div>
    <div id="ghosts-section">
      <h3 class="section-heading">Unresolved Links</h3>
      <ul id="ghosts-list"></ul>
    </div>
    <div id="empty-state">
      <p>No notes link to this page yet</p>
    </div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  /**
   * Dispose all listeners.
   */
  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}

/**
 * Generate a random nonce string for CSP.
 */
function getNonce(): string {
  let text = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
