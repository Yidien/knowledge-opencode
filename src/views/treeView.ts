import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { ErrorHandler } from '../utils/errorHandler';

/**
 * KnowledgeBaseTreeItem — represents a single node (file or folder) in the
 * knowledge-base sidebar tree.
 */
export class KnowledgeBaseTreeItem extends vscode.TreeItem {
  constructor(
    public readonly label: string,
    public readonly collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly isDirectory: boolean,
    public readonly filePath?: string,
  ) {
    super(label, collapsibleState);

    // Assign context value for menu contributions (used in package.json when-clauses)
    this.contextValue = isDirectory ? 'kbFolder' : 'kbFile';

    if (!isDirectory && filePath) {
      // Markdown leaf — clicking opens the file
      this.command = {
        command: 'knowledgeOpencode.openFile',
        title: 'Open File',
        arguments: [vscode.Uri.file(filePath)],
      };

      // Use the built-in markdown file icon
      this.iconPath = new vscode.ThemeIcon('markdown');
    } else if (isDirectory) {
      this.iconPath = new vscode.ThemeIcon('folder');
    }
  }
}

/**
 * KnowledgeBaseTreeProvider — drives the "Knowledge Base" sidebar tree view.
 *
 * Scans the configured rootPath recursively and lists directories and `.md`
 * files.  Folders are shown as collapsible nodes; markdown files are leaves.
 */
export class KnowledgeBaseTreeProvider implements vscode.TreeDataProvider<KnowledgeBaseTreeItem> {
  // ── Change event ───────────────────────────────────────────────────────────
  private _onDidChangeTreeData = new vscode.EventEmitter<KnowledgeBaseTreeItem | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private rootPath: string) {}

  // ── TreeDataProvider interface ─────────────────────────────────────────────

  /**
   * Returns the TreeItem representation for the given element.
   * The element is already a KnowledgeBaseTreeItem, so we return it directly.
   */
  getTreeItem(element: KnowledgeBaseTreeItem): vscode.TreeItem {
    return element;
  }

  /**
   * Returns the child nodes for the given element.
   * When `element` is undefined the tree is asking for the root-level children.
   */
  getChildren(element?: KnowledgeBaseTreeItem): Thenable<KnowledgeBaseTreeItem[]> {
    // If no root is configured, show nothing
    if (!this.rootPath) {
      return Promise.resolve([]);
    }

    const dirPath = element ? element.filePath! : this.rootPath;
    return Promise.resolve(this._scanDirectory(dirPath));
  }

  /**
   * Returns the parent of an element (required for `reveal()`).
   * Direct children of root have no parent; deeper nodes find their parent
   * by walking the directory path upward.
   */
  getParent(element: KnowledgeBaseTreeItem): KnowledgeBaseTreeItem | undefined {
    if (!element.filePath) {
      return undefined;
    }

    const parentDir = path.dirname(element.filePath);

    // If the parent is the root itself, there is no explicit parent node
    if (parentDir === this.rootPath || !parentDir.startsWith(this.rootPath)) {
      return undefined;
    }

    return new KnowledgeBaseTreeItem(
      path.basename(parentDir),
      vscode.TreeItemCollapsibleState.Collapsed,
      true,
      parentDir,
    );
  }

  // ── Refresh ────────────────────────────────────────────────────────────────

  /** Trigger a full tree refresh (e.g. after file-system changes). */
  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  // ── Internal helpers ───────────────────────────────────────────────────────

  /**
   * Scan a directory and return tree items sorted: folders first (A→Z),
   * then .md files (A→Z).  Only `.md` files are included as leaves.
   */
  private _scanDirectory(dirPath: string): KnowledgeBaseTreeItem[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      // Directory may have been deleted between reads
      return [];
    }

    const folders: KnowledgeBaseTreeItem[] = [];
    const files: KnowledgeBaseTreeItem[] = [];

    for (const entry of entries) {
      // Skip hidden entries (starting with .)
      if (entry.name.startsWith('.')) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        folders.push(
          new KnowledgeBaseTreeItem(
            entry.name,
            vscode.TreeItemCollapsibleState.Collapsed,
            true,
            fullPath,
          ),
        );
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(
          new KnowledgeBaseTreeItem(
            entry.name,
            vscode.TreeItemCollapsibleState.None,
            false,
            fullPath,
          ),
        );
      }
    }

    // Sort each group alphabetically (case-insensitive)
    const cmp = (a: KnowledgeBaseTreeItem, b: KnowledgeBaseTreeItem) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });

    folders.sort(cmp);
    files.sort(cmp);

    return [...folders, ...files];
  }
}

/**
 * Register all tree-view related commands and the provider itself.
 * Called once from `activate()`.
 */
export function registerTreeView(
  context: vscode.ExtensionContext,
  rootPath: string,
): KnowledgeBaseTreeProvider {
  const provider = new KnowledgeBaseTreeProvider(rootPath);

  // Register the TreeDataProvider for the view contributed in package.json
  const treeView = vscode.window.createTreeView('knowledgeOpencode.kbTree', {
    treeDataProvider: provider,
    showCollapseAll: true,
  });

  context.subscriptions.push(treeView);

  // ── Command: open file in editor ───────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.openFile',
      (uri: vscode.Uri) => {
        vscode.window.showTextDocument(uri);
      },
    ),
  );

  // ── Command: New Note ──────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.kbTree.newNote',
      async (item?: KnowledgeBaseTreeItem) => {
        const targetDir = item?.isDirectory ? item.filePath! : rootPath;
        const name = await vscode.window.showInputBox({
          prompt: 'Note name (without .md)',
          placeHolder: 'my-note',
        });
        if (!name) {
          return;
        }

        const filePath = path.join(targetDir, `${name}.md`);
        try {
          fs.writeFileSync(filePath, `---\ntitle: ${name}\n---\n\n`, 'utf-8');
          provider.refresh();
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
          await vscode.window.showTextDocument(doc);
        } catch (err) {
          const handled = ErrorHandler.handle(err);
          ErrorHandler.logError(handled);
          vscode.window.showErrorMessage(handled.userMessage);
        }
      },
    ),
  );

  // ── Command: New Folder ────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.kbTree.newFolder',
      async (item?: KnowledgeBaseTreeItem) => {
        const targetDir = item?.isDirectory ? item.filePath! : rootPath;
        const name = await vscode.window.showInputBox({
          prompt: 'Folder name',
          placeHolder: 'my-folder',
        });
        if (!name) {
          return;
        }

        const dirPath = path.join(targetDir, name);
        try {
          fs.mkdirSync(dirPath, { recursive: true });
          provider.refresh();
        } catch (err) {
          const handled = ErrorHandler.handle(err);
          ErrorHandler.logError(handled);
          vscode.window.showErrorMessage(handled.userMessage);
        }
      },
    ),
  );

  // ── Command: Delete ────────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.kbTree.delete',
      async (item?: KnowledgeBaseTreeItem) => {
        if (!item?.filePath) {
          return;
        }

        const confirm = await vscode.window.showWarningMessage(
          `Delete "${item.label}"?`,
          { modal: true },
          'Delete',
        );
        if (confirm !== 'Delete') {
          return;
        }

        try {
          fs.rmSync(item.filePath, { recursive: true, force: true });
          provider.refresh();
        } catch (err) {
          const handled = ErrorHandler.handle(err);
          ErrorHandler.logError(handled);
          vscode.window.showErrorMessage(handled.userMessage);
        }
      },
    ),
  );

  // ── Command: Rename ────────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.kbTree.rename',
      async (item?: KnowledgeBaseTreeItem) => {
        if (!item?.filePath) {
          return;
        }

        const newName = await vscode.window.showInputBox({
          prompt: 'New name',
          value: item.label,
        });
        if (!newName || newName === item.label) {
          return;
        }

        const parentDir = path.dirname(item.filePath);
        const newPath = path.join(parentDir, newName);

        try {
          fs.renameSync(item.filePath, newPath);
          provider.refresh();
        } catch (err) {
          const handled = ErrorHandler.handle(err);
          ErrorHandler.logError(handled);
          vscode.window.showErrorMessage(handled.userMessage);
        }
      },
    ),
  );

  // ── Command: Link to OpenCode ──────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'knowledgeOpencode.kbTree.linkToOpenCode',
      async (item?: KnowledgeBaseTreeItem) => {
        if (!item?.filePath) {
          return;
        }
        // Placeholder: actual OpenCode linking logic will be implemented later
        vscode.window.showInformationMessage(
          `Linking "${item.label}" to OpenCode project…`,
        );
      },
    ),
  );

  return provider;
}
