import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { spawn, ChildProcess } from 'child_process';
import { LinkGraph } from './engine/linkGraph';
import { BacklinksPanel } from './views/backlinksPanel';
import { UnifiedSidebarProvider } from './views/unifiedSidebar';
import { OpenCodeClient } from './opencode/client';
import { AIChatPanel } from './views/aiChatPanel';
import { SearchPanel } from './views/searchPanel';
import { GitChangesPanel } from './views/gitChangesPanel';
import { registerTreeView } from './views/treeView';
import { ContextSwitcher } from './integration/contextSwitcher';
import { StateManager } from './state/persistence';
import { COMMANDS, registerCommand } from './commands';

let opencodeProcess: ChildProcess | undefined;

/** Generate a timestamp-based filename like 2026-06-11-2230.md */
function generateNoteFileName(): string {
  const now = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.md`;
}

/** Start opencode serve as a child process if configured */
function startOpenCodeServer(context: vscode.ExtensionContext): void {
  const config = vscode.workspace.getConfiguration('knowledgeOpencode');
  if (!config.get<boolean>('autoStartOpencode', false)) return;

  if (opencodeProcess) return; // Already running

  try {
    opencodeProcess = spawn('opencode', ['serve'], {
      cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(),
      stdio: 'ignore',
      detached: false,
    });

    opencodeProcess.on('error', () => {
      opencodeProcess = undefined;
    });

    opencodeProcess.on('exit', () => {
      opencodeProcess = undefined;
    });

    context.subscriptions.push({
      dispose: () => {
        if (opencodeProcess) {
          opencodeProcess.kill();
          opencodeProcess = undefined;
        }
      },
    });
  } catch {
    // Silent — user can start manually
    opencodeProcess = undefined;
  }
}

/**
 * Activates the Knowledge+OpenCode extension.
 * Called by VS Code when the extension is activated (onStartupFinished).
 */
export function activate(context: vscode.ExtensionContext): void {
  console.log('Knowledge+OpenCode extension activating...');

  try {
    // Shared link graph (in-memory index of wiki links)
    const linkGraph = new LinkGraph();

    // Initialize OpenCode client from configuration
    const config = vscode.workspace.getConfiguration('knowledgeOpencode');
    const serverUrl = config.get<string>('opencodeServerUrl', 'http://localhost:4096');
    const client = new OpenCodeClient(serverUrl);

    // Try auto-start opencode serve
    startOpenCodeServer(context);

    // Initialize AI Chat Panel
    const aiChatPanel = new AIChatPanel(context, client);
    context.subscriptions.push({ dispose: () => aiChatPanel.dispose() });

    // Initialize State Manager for persistence
    const stateManager = new StateManager(context.globalState);

    // Initialize Context Switcher (KB ↔ OpenCode Project mode)
    const contextSwitcher = new ContextSwitcher(stateManager, aiChatPanel);

    // Initialize Search Panel
    const searchPanel = new SearchPanel(context);
    context.subscriptions.push({ dispose: () => searchPanel.dispose() });

    // Initialize Git Changes Panel
    const gitChangesPanel = new GitChangesPanel(context);
    context.subscriptions.push({ dispose: () => gitChangesPanel.dispose() });

    // Register: Backlinks Panel
    const backlinksPanel = new BacklinksPanel(context.extensionUri, linkGraph);
    const backlinksViewDisposable = vscode.window.registerWebviewViewProvider(
      BacklinksPanel.viewType,
      backlinksPanel,
    );
    context.subscriptions.push(backlinksViewDisposable);

    // Register: Unified Sidebar (tree + backlinks + project status)
    const unifiedSidebar = new UnifiedSidebarProvider(
      context.extensionUri,
      linkGraph,
      client,
    );
    const unifiedSidebarDisposable = vscode.window.registerWebviewViewProvider(
      UnifiedSidebarProvider.viewType,
      unifiedSidebar,
    );
    context.subscriptions.push(unifiedSidebarDisposable);

    // Register: New Note
    registerCommand(context, COMMANDS.newNote, async () => {
      const kbRoot = vscode.workspace
        .getConfiguration('knowledgeOpencode')
        .get<string>('knowledgeBaseRoot', '');

      if (!kbRoot) {
        // No KB root configured — ask user
        const chosen = await vscode.window.showOpenDialog({
          canSelectFolders: true,
          canSelectFiles: false,
          openLabel: 'Select Knowledge Base folder',
          title: 'Choose a folder for your knowledge base',
        });
        if (!chosen || chosen.length === 0) return;
        await vscode.workspace
          .getConfiguration('knowledgeOpencode')
          .update('knowledgeBaseRoot', chosen[0].fsPath, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage('Knowledge Base root set! Create a new note to get started.');
        // Also register the tree view now
        registerTreeView(context, chosen[0].fsPath);
        return;
      }

      // Ensure the directory exists
      if (!fs.existsSync(kbRoot)) {
        fs.mkdirSync(kbRoot, { recursive: true });
      }

      const fileName = generateNoteFileName();
      const filePath = path.join(kbRoot, fileName);

      // Create the file with template content
      const template = `---
title: Untitled
tags: []
created: ${new Date().toISOString()}
---

# Untitled

`;
      fs.writeFileSync(filePath, template, 'utf-8');

      // Open it in the editor
      const doc = await vscode.workspace.openTextDocument(filePath);
      await vscode.window.showTextDocument(doc);
    });

    // Register: Create OpenCode Project from Note
    registerCommand(context, COMMANDS.createProject, () => {
      vscode.window.showInformationMessage('Knowledge: Create OpenCode Project from Note command executed');
    });

    // Register: Toggle AI Chat
    registerCommand(context, COMMANDS.toggleAIChat, () => {
      aiChatPanel.show();
    });

    // Register: Toggle Search Panel
    registerCommand(context, COMMANDS.toggleSearch, () => {
      searchPanel.show();
    });

    // Register: Show Git Changes Panel
    registerCommand(context, COMMANDS.showGitChanges, () => {
      gitChangesPanel.show();
    });

    // Register: Sync Project
    registerCommand(context, COMMANDS.syncProject, () => {
      vscode.window.showInformationMessage('Knowledge: Sync Project executed');
    });

    // Register: Switch Context (KB ↔ OpenCode Project mode)
    registerCommand(context, COMMANDS.switchContext, async () => {
      const currentMode = contextSwitcher.getCurrentMode();
      if (currentMode === 'knowledgeBase') {
        const projectId = stateManager.getActiveProject();
        if (projectId) {
          await contextSwitcher.switchTo('opencodeProject', projectId);
        } else {
          vscode.window.showWarningMessage('No active OpenCode project. Link a note to a project first.');
        }
      } else {
        await contextSwitcher.switchTo('knowledgeBase');
      }
    });

    // Register: Knowledge Base Tree View
    const kbRoot = vscode.workspace.getConfiguration('knowledgeOpencode').get<string>('knowledgeBaseRoot', '');
    if (kbRoot) {
      registerTreeView(context, kbRoot);
    }

    console.log('Knowledge+OpenCode extension activated successfully');
  } catch (err) {
    console.error('Knowledge+OpenCode activation failed:', err);
    vscode.window.showErrorMessage(`Knowledge+OpenCode 启动失败: ${err}`);
  }
}

/**
 * Deactivates the Knowledge+OpenCode extension.
 * Called by VS Code when the extension is deactivated.
 */
export function deactivate(): void {
  if (opencodeProcess) {
    opencodeProcess.kill();
    opencodeProcess = undefined;
  }
  console.log('Knowledge+OpenCode extension deactivated');
}
