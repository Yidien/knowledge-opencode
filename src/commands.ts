import * as vscode from 'vscode';

/**
 * Command IDs for the Knowledge+OpenCode extension.
 * These constants are used both for registration (extension.ts) and
 * for package.json contributes.commands / contributes.keybindings.
 */
export const COMMANDS = {
  /** Create a new Markdown note (Ctrl+Shift+N) */
  newNote: 'knowledgeOpencode.newNote',
  /** Create an OpenCode project from the current note (Ctrl+Shift+P) */
  createProject: 'knowledgeOpencode.createProject',
  /** Toggle the AI chat panel (Ctrl+Shift+L) */
  toggleAIChat: 'knowledgeOpencode.toggleAIChat',
  /** Toggle the search panel (Ctrl+Shift+F) */
  toggleSearch: 'knowledgeOpencode.toggleSearch',
  /** Switch between Knowledge Base and OpenCode Project mode (Ctrl+Shift+`) */
  switchContext: 'knowledgeOpencode.switchContext',
  /** Manually trigger a sync with OpenCode */
  syncProject: 'knowledgeOpencode.syncProject',
  /** Open the git changelog panel */
  showGitChanges: 'knowledgeOpencode.showGitChanges',
} as const;

/** All 7 command IDs as an array for enumeration */
export const ALL_COMMAND_IDS: readonly string[] = Object.values(COMMANDS);

/**
 * Registers a single command with the VS Code extension context.
 * Returns the disposable so callers can push it onto subscriptions.
 */
export function registerCommand(
  context: vscode.ExtensionContext,
  command: string,
  callback: (...args: any[]) => any,
): vscode.Disposable {
  const disposable = vscode.commands.registerCommand(command, callback);
  context.subscriptions.push(disposable);
  return disposable;
}

/**
 * Registers all 7 Knowledge+OpenCode commands with the given callbacks.
 * Each callback is associated with its command ID via the COMMANDS map.
 *
 * @example
 * ```ts
 * registerAllCommands(context, {
 *   [COMMANDS.newNote]: () => { ... },
 *   [COMMANDS.toggleAIChat]: () => aiChatPanel.show(),
 *   ...
 * });
 * ```
 */
export function registerAllCommands(
  context: vscode.ExtensionContext,
  handlers: Record<string, (...args: any[]) => any>,
): void {
  for (const commandId of ALL_COMMAND_IDS) {
    const handler = handlers[commandId];
    if (handler) {
      registerCommand(context, commandId, handler);
    }
  }
}