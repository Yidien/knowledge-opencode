import * as vscode from 'vscode';
import * as path from 'path';
import { OpenCodeClient } from '../opencode/client';
import { WebviewMessageType } from '../types/webview';
import { AIMessage, createMessage } from '../types/ai';
import { ErrorHandler } from '../utils/errorHandler';

export class AIChatPanel {
  private panel: vscode.WebviewPanel | undefined;
  private client: OpenCodeClient;
  private context: vscode.ExtensionContext;
  private disposables: vscode.Disposable[] = [];
  private conversation: AIMessage[] = [];
  private currentNoteId: string | undefined;
  private isStreaming = false;
  private currentSessionId: string | undefined;

  constructor(context: vscode.ExtensionContext, client: OpenCodeClient) {
    this.context = context;
    this.client = client;
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Two);
      return;
    }
    this.createPanel();
  }

  async switchNoteContext(noteId: string): Promise<void> {
    if (this.currentNoteId === noteId) return;
    this.currentNoteId = noteId;
    this.conversation = [];
    try {
      const session = await this.client.createSession(`Discussion: ${noteId}`);
      if (session.id) {
        this.currentSessionId = session.id;
      }
    } catch (err) {
      ErrorHandler.logError(ErrorHandler.handle(err));
    }
    if (this.panel) {
      this.sendToWebview('LOAD_CONVERSATION', { messages: [] });
    }
  }

  dispose(): void {
    this.panel?.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }

  private createPanel(): void {
    this.panel = vscode.window.createWebviewPanel(
      'aiDiscussion',
      'AI Discussion',
      vscode.ViewColumn.Two,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'chat')),
        ],
      },
    );

    this.panel.webview.html = this.getHtml();

    this.panel.webview.onDidReceiveMessage(
      (msg) => this.handleWebviewMessage(msg),
      null,
      this.disposables,
    );

    this.panel.onDidDispose(
      () => {
        this.panel = undefined;
        this.disposables.forEach((d) => d.dispose());
        this.disposables = [];
      },
      null,
      this.disposables,
    );

    this.checkServerStatus();
  }

  private getHtml(): string {
    if (!this.panel) return '';

    const webview = this.panel.webview;
    const htmlPath = path.join(this.context.extensionPath, 'dist', 'webviews', 'chat', 'index.html');
    const styleUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'chat', 'style.css')),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webviews', 'chat', 'main.js')),
    );

    const fs = require('fs');
    let html = fs.readFileSync(htmlPath, 'utf-8');
    html = html.replace('{{styleUri}}', styleUri.toString());
    html = html.replace('{{scriptUri}}', scriptUri.toString());

    return html;
  }

  private async handleWebviewMessage(msg: { type: string; payload?: any }): Promise<void> {
    switch (msg.type) {
      case 'SEND_PROMPT': {
        const text = msg.payload?.text;
        if (!text || typeof text !== 'string') return;
        await this.handleUserPrompt(text);
        break;
      }
      case 'CONVERSATION_SAVE': {
        await this.saveConversation();
        break;
      }
      case 'RETRY_CONNECTION': {
        await this.checkServerStatus();
        break;
      }
      case 'WEBVIEW_READY': {
        if (this.conversation.length > 0) {
          this.sendToWebview('LOAD_CONVERSATION', { messages: this.conversation });
        }
        break;
      }
    }
  }

  private async handleUserPrompt(text: string): Promise<void> {
    this.conversation.push(createMessage('user', text));

    if (!this.currentSessionId) {
      try {
        const session = await this.client.createSession(`Discussion: ${this.currentNoteId ?? 'general'}`);
        if (session.id) {
          this.currentSessionId = session.id;
        } else {
          this.sendToWebview('ERROR', { message: 'Failed to create OpenCode session' });
          return;
        }
      } catch (err) {
        ErrorHandler.logError(ErrorHandler.handle(err));
        this.sendToWebview('OFFLINE', {});
        return;
      }
    }

    this.isStreaming = true;
    let fullResponse = '';

    try {
      const generator = this.client.streamResponse(this.currentSessionId, text);

      for await (const chunk of generator) {
        if (!this.isStreaming) break;

        if (chunk === '[CONNECTION_REFUSED]') {
          this.sendToWebview('STREAM_CHUNK', '[CONNECTION_REFUSED]');
          this.isStreaming = false;
          return;
        }

        if (chunk.startsWith('[ERROR')) {
          this.sendToWebview('ERROR', { message: chunk });
          this.isStreaming = false;
          return;
        }

        fullResponse += chunk;
        this.sendToWebview('STREAM_CHUNK', chunk);
      }

      if (fullResponse) {
        this.conversation.push(createMessage('assistant', fullResponse));
      }
      this.sendToWebview('STREAM_DONE', {});
    } catch (err) {
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      this.sendToWebview('ERROR', { message: handled.userMessage });
    } finally {
      this.isStreaming = false;
    }
  }

  private async checkServerStatus(): Promise<void> {
    const health = await this.client.healthCheck();
    if (health.healthy) {
      this.sendToWebview('ONLINE', {});
    } else {
      this.sendToWebview('OFFLINE', {});
    }
  }

  private async saveConversation(): Promise<void> {
    if (this.conversation.length === 0) {
      vscode.window.showInformationMessage('No conversation to save.');
      return;
    }

    const lines: string[] = ['', '## AI Discussion', ''];

    for (const msg of this.conversation) {
      const prefix = msg.role === 'user' ? '**You:**' : '**AI:**';
      lines.push(prefix);
      lines.push('');
      lines.push(msg.content);
      lines.push('');
    }

    const markdown = lines.join('\n');

    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.languageId === 'markdown') {
      const edit = new vscode.WorkspaceEdit();
      const lastLine = editor.document.lineAt(editor.document.lineCount - 1);
      edit.insert(editor.document.uri, lastLine.range.end, markdown);
      await vscode.workspace.applyEdit(edit);
      vscode.window.showInformationMessage('Conversation saved to note.');
    } else {
      await vscode.env.clipboard.writeText(markdown);
      vscode.window.showInformationMessage('Conversation copied to clipboard (no active note).');
    }

    this.sendToWebview('CONVERSATION_SAVED', {});
  }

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
