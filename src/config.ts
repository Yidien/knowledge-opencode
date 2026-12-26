import * as vscode from 'vscode';

const CONFIG_SECTION = 'knowledgeOpencode';

/**
 * Extension configuration wrapper around vscode.workspace.getConfiguration.
 * Provides typed getters for all settings and a change listener.
 */
export class ExtensionConfig {
  private disposables: vscode.Disposable[] = [];
  private changeHandlers: Array<() => void> = [];

  constructor() {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(CONFIG_SECTION)) {
          this.changeHandlers.forEach((h) => h());
        }
      })
    );
  }

  private get<T>(key: string, defaultValue: T): T {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return config.get<T>(key, defaultValue);
  }

  getKnowledgeBaseRoot(): string {
    return this.get<string>('knowledgeBaseRoot', '');
  }

  getOpencodeServerUrl(): string {
    return this.get<string>('opencodeServerUrl', 'http://localhost:4096');
  }

  getMetasoApiKey(): string {
    return this.get<string>('metasoApiKey', '');
  }

  getAlphaxivApiKey(): string {
    return this.get<string>('alphaxivApiKey', '');
  }

  getProjectRoot(): string {
    return this.get<string>('projectRoot', '');
  }

  getAiModel(): string {
    return this.get<string>('aiModel', 'ksyun/deepseek-v4-pro');
  }

  getSyncInterval(): number {
    return this.get<number>('syncInterval', 5000);
  }

  getMaxNoteSize(): number {
    return this.get<number>('maxNoteSize', 1048576);
  }

  /**
   * Register a change handler that fires when knowledgeOpencode settings change.
   * Returns a disposable to unregister.
   */
  onDidChange(handler: () => void): { dispose: () => void } {
    this.changeHandlers.push(handler);
    return {
      dispose: () => {
        const idx = this.changeHandlers.indexOf(handler);
        if (idx !== -1) {
          this.changeHandlers.splice(idx, 1);
        }
      },
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.changeHandlers = [];
  }
}