import * as vscode from 'vscode';
import * as path from 'path';
import { MetasoClient } from '../search/metaso';
import { AlphaXivClient } from '../search/alphaxiv';
import { ArxivClient } from '../search/arxiv';
import type { SearchResult } from '../types/search';
import { ErrorHandler } from '../utils/errorHandler';

/**
 * SearchPanel: manages the Search Results webview panel.
 *
 * - Creates a WebviewPanel in ViewColumn.Two (right side, same as AI Chat)
 * - Tabbed interface: 秘塔AI | alphaXiv | arXiv | All
 * - Receives SEARCH_QUERY from webview → calls appropriate search client
 * - Routes: metaso → MetasoClient, alphaxiv → AlphaXivClient, arxiv → ArxivClient
 * - "All" source → calls all 3 in parallel, returns merged results with source badges
 * - Sends SEARCH_RESULTS back to webview
 * - Handles "Save to KB" messages (future integration)
 */
export class SearchPanel {
  private panel: vscode.WebviewPanel | undefined;
  private disposables: vscode.Disposable[] = [];
  private metasoClient: MetasoClient | undefined;
  private alphaxivClient: AlphaXivClient;
  private arxivClient: ArxivClient;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.alphaxivClient = new AlphaXivClient();
    this.arxivClient = new ArxivClient();
    this.initMetasoClient();
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Show or create the search panel.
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
    this.panel?.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }

  // -----------------------------------------------------------------------
  // Panel creation
  // -----------------------------------------------------------------------

  private createPanel(): void {
    this.panel = vscode.window.createWebviewPanel(
      'searchPanel',
      'Search Results',
      vscode.ViewColumn.Two,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'search')),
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
        this.panel = undefined;
        this.disposables.forEach((d) => d.dispose());
        this.disposables = [];
      },
      null,
      this.disposables,
    );
  }

  // -----------------------------------------------------------------------
  // HTML generation
  // -----------------------------------------------------------------------

  private getHtml(): string {
    if (!this.panel) return '';

    const webview = this.panel.webview;
    const htmlPath = path.join(this.context.extensionPath, 'dist', 'webviews', 'search', 'index.html');
    const styleUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'search', 'style.css')),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'search', 'main.js')),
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
      case 'SEARCH_QUERY': {
        const { query, source } = msg.payload ?? {};
        if (!query || typeof query !== 'string') return;
        await this.handleSearch(query, source);
        break;
      }

      case 'SAVE_TO_KB': {
        await this.handleSaveToKB(msg.payload);
        break;
      }

      case 'OPEN_URL': {
        const url = msg.payload?.url;
        if (url) {
          vscode.env.openExternal(vscode.Uri.parse(url));
        }
        break;
      }
    }
  }

  /**
   * Process a search query against the specified source(s).
   */
  private async handleSearch(query: string, source: string): Promise<void> {
    this.sendToWebview('SEARCH_LOADING', { source });

    try {
      let results: SearchResult[] = [];

      switch (source) {
        case 'metaso':
          results = await this.searchMetaso(query);
          break;
        case 'alphaxiv':
          results = await this.searchAlphaXiv(query);
          break;
        case 'arxiv':
          results = await this.searchArxiv(query);
          break;
        case 'all':
          results = await this.searchAll(query);
          break;
        default:
          this.sendToWebview('SEARCH_ERROR', { source, message: `Unknown source: ${source}` });
          return;
      }

      this.sendToWebview('SEARCH_RESULTS', { source, results });
    } catch (err) {
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      this.sendToWebview('SEARCH_ERROR', { source, message: handled.userMessage });
    }
  }

  /**
   * Search all sources in parallel, merge results.
   */
  private async searchAll(query: string): Promise<SearchResult[]> {
    const [metaso, alphaxiv, arxiv] = await Promise.allSettled([
      this.searchMetaso(query),
      this.searchAlphaXiv(query),
      this.searchArxiv(query),
    ]);

    const results: SearchResult[] = [];

    if (metaso.status === 'fulfilled') {
      results.push(...metaso.value);
    }
    if (alphaxiv.status === 'fulfilled') {
      results.push(...alphaxiv.value);
    }
    if (arxiv.status === 'fulfilled') {
      results.push(...arxiv.value);
    }

    return results;
  }

  // -----------------------------------------------------------------------
  // Source-specific search helpers
  // -----------------------------------------------------------------------

  private async searchMetaso(query: string): Promise<SearchResult[]> {
    if (!this.metasoClient) {
      throw new Error('秘塔AI API key not configured. Set knowledgeOpencode.metasoApiKey in settings.');
    }

    const response = await this.metasoClient.search({ query, scope: 'scholar', size: 10 });
    return response.results.map((r) => ({
      source: 'metaso' as const,
      title: r.title,
      snippet: r.snippet,
      url: r.url,
      date: r.date,
      metadata: { scope: r.scope, score: r.score },
    }));
  }

  private async searchAlphaXiv(query: string): Promise<SearchResult[]> {
    const papers = await this.alphaxivClient.searchPapers(query, 10);
    return papers.map((p) => ({
      source: 'alphaxiv' as const,
      title: p.title,
      snippet: p.abstract,
      url: p.url,
      date: p.publishedDate,
      metadata: { arxivId: p.arxivId, authors: p.authors },
    }));
  }

  private async searchArxiv(query: string): Promise<SearchResult[]> {
    const papers = await this.arxivClient.searchPapers(query, 10);
    return papers.map((p) => ({
      source: 'arxiv' as const,
      title: p.title,
      snippet: p.abstract,
      url: p.url,
      date: p.publishedDate,
      metadata: { arxivId: p.arxivId, authors: p.authors },
    }));
  }

  // -----------------------------------------------------------------------
  // Save to KB
  // -----------------------------------------------------------------------

  /**
   * Handle save-to-KB request from webview.
   * Creates a markdown note from the search result.
   */
  private async handleSaveToKB(payload: { title: string; url: string; snippet: string; source: string }): Promise<void> {
    if (!payload?.title || !payload?.url) return;

    // Build markdown content from the search result
    const lines = [
      `---`,
      `title: "${payload.title.replace(/"/g, '\\"')}"`,
      `source: ${payload.source}`,
      `url: ${payload.url}`,
      `created: ${new Date().toISOString()}`,
      `---`,
      ``,
      `# ${payload.title}`,
      ``,
      `> Source: [${payload.source}](${payload.url})`,
      ``,
      `## Summary`,
      ``,
      payload.snippet || 'No summary available.',
      ``,
    ];

    const markdown = lines.join('\n');

    // Copy to clipboard for now (full KB integration in Task 16)
    await vscode.env.clipboard.writeText(markdown);
    vscode.window.showInformationMessage(`"${payload.title}" copied to clipboard as markdown. Save to KB integration coming soon.`);

    this.sendToWebview('SAVE_TO_KB_DONE', { title: payload.title });
  }

  // -----------------------------------------------------------------------
  // Metaso client initialization
  // -----------------------------------------------------------------------

  private initMetasoClient(): void {
    const config = vscode.workspace.getConfiguration('knowledgeOpencode');
    const apiKey = config.get<string>('metasoApiKey', '');
    if (apiKey) {
      this.metasoClient = new MetasoClient(apiKey);
    }
  }

  // -----------------------------------------------------------------------
  // Webview communication
  // -----------------------------------------------------------------------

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
