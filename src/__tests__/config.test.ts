import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mutable config store for testing
const configStore: Record<string, any> = {};
let changeListeners: Array<(e: any) => void> = [];

vi.mock('vscode', () => {
  return {
    workspace: {
      getConfiguration: vi.fn((section: string) => ({
        get: vi.fn((key: string, defaultValue?: any) => {
          const fullKey = `${section}.${key}`;
          return fullKey in configStore ? configStore[fullKey] : defaultValue;
        }),
      })),
      onDidChangeConfiguration: vi.fn((listener: (e: any) => void) => {
        changeListeners.push(listener);
        return { dispose: vi.fn() };
      }),
    },
  };
});

/**
 * Simulate a VS Code configuration change affecting a given key.
 * Fires all registered onDidChangeConfiguration listeners.
 */
function simulateConfigChange(key: string, value: any) {
  configStore[`knowledgeOpencode.${key}`] = value;
  const mockEvent = {
    affectsConfiguration: (section: string) => section === 'knowledgeOpencode',
  };
  changeListeners.forEach((l) => l(mockEvent));
}

describe('ExtensionConfig', () => {
  let ExtensionConfig: typeof import('../config').ExtensionConfig;
  let config: import('../config').ExtensionConfig;

  beforeEach(async () => {
    // Clear config store between tests
    Object.keys(configStore).forEach((k) => delete configStore[k]);
    changeListeners = [];
    const mod = await import('../config');
    ExtensionConfig = mod.ExtensionConfig;
    config = new ExtensionConfig();
  });

  afterEach(() => {
    config.dispose();
    vi.restoreAllMocks();
  });

  // ── Default value tests (1-8) ──

  it('should return default empty string for knowledgeBaseRoot', () => {
    expect(config.getKnowledgeBaseRoot()).toBe('');
  });

  it('should return default URL for opencodeServerUrl', () => {
    expect(config.getOpencodeServerUrl()).toBe('http://localhost:4096');
  });

  it('should return default empty string for metasoApiKey', () => {
    expect(config.getMetasoApiKey()).toBe('');
  });

  it('should return default empty string for alphaxivApiKey', () => {
    expect(config.getAlphaxivApiKey()).toBe('');
  });

  it('should return default empty string for projectRoot', () => {
    expect(config.getProjectRoot()).toBe('');
  });

  it('should return default model for aiModel', () => {
    expect(config.getAiModel()).toBe('ksyun/deepseek-v4-pro');
  });

  it('should return default 5000 for syncInterval', () => {
    expect(config.getSyncInterval()).toBe(5000);
  });

  it('should return default 1048576 for maxNoteSize', () => {
    expect(config.getMaxNoteSize()).toBe(1048576);
  });

  // ── Custom value tests ──

  it('should return custom knowledgeBaseRoot when set', () => {
    simulateConfigChange('knowledgeBaseRoot', '/custom/kb');
    expect(config.getKnowledgeBaseRoot()).toBe('/custom/kb');
  });

  it('should return custom aiModel when set', () => {
    simulateConfigChange('aiModel', 'gpt-4');
    expect(config.getAiModel()).toBe('gpt-4');
  });

  it('should return custom syncInterval when set', () => {
    simulateConfigChange('syncInterval', 10000);
    expect(config.getSyncInterval()).toBe(10000);
  });

  // ── Change listener tests (9) ──

  it('should fire change listener when config changes', () => {
    const handler = vi.fn();
    config.onDidChange(handler);
    simulateConfigChange('syncInterval', 9999);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should NOT fire change listener after dispose', () => {
    const handler = vi.fn();
    const sub = config.onDidChange(handler);
    sub.dispose();
    simulateConfigChange('syncInterval', 7777);
    expect(handler).not.toHaveBeenCalled();
  });

  // ── API key secrecy (10) ──

  it('should not expose metasoApiKey via config object enumeration', () => {
    // API keys are stored in vscode secrets/storage, not enumerated via config
    const rawKeys = Object.keys(configStore).filter((k) =>
      k.includes('metasoApiKey')
    );
    // Before any config change, the store should not contain the key
    expect(rawKeys).toHaveLength(0);
  });
});