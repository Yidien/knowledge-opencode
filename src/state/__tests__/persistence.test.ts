import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StateManager, type SearchHistoryEntry } from '../persistence';

// ---------------------------------------------------------------------------
// Mock vscode.globalState with an in-memory map
// ---------------------------------------------------------------------------

function createMockGlobalState() {
  const store = new Map<string, any>();

  return {
    get: vi.fn(<T>(key: string, defaultValue?: T): T | undefined => {
      const val = store.get(key);
      return val !== undefined ? (val as T) : defaultValue;
    }),
    update: vi.fn((key: string, value: any): Thenable<void> => {
      store.set(key, value);
      return Promise.resolve();
    }),
    keys: vi.fn(() => Array.from(store.keys())),
    // Expose store for test assertions
    _store: store,
  };
}

type MockGlobalState = ReturnType<typeof createMockGlobalState>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createManager(): { manager: StateManager; state: MockGlobalState } {
  const state = createMockGlobalState();
  const manager = new StateManager(state as any);
  return { manager, state };
}

function makeEntry(overrides?: Partial<SearchHistoryEntry>): SearchHistoryEntry {
  return {
    query: 'test query',
    source: 'test',
    timestamp: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('StateManager', () => {
  let manager: StateManager;
  let state: MockGlobalState;

  beforeEach(() => {
    const m = createManager();
    manager = m.manager;
    state = m.state;
  });

  // Test 1: Set and get activeKB round-trips correctly
  it('should set and get activeKnowledgeBase', () => {
    expect(manager.getActiveKB()).toBeNull();

    manager.setActiveKB('/path/to/kb');
    expect(manager.getActiveKB()).toBe('/path/to/kb');

    manager.setActiveKB(null);
    expect(manager.getActiveKB()).toBeNull();
  });

  // Test 2: Set and get activeProject round-trips correctly
  it('should set and get activeProject', () => {
    expect(manager.getActiveProject()).toBeNull();

    manager.setActiveProject('proj-123');
    expect(manager.getActiveProject()).toBe('proj-123');

    manager.setActiveProject(null);
    expect(manager.getActiveProject()).toBeNull();
  });

  // Test 3: Add search entry → history has entry
  it('should add search entry to history', () => {
    const entry = makeEntry({ query: 'hello world' });
    manager.addSearchEntry(entry);

    const history = manager.getSearchHistory();
    expect(history).toHaveLength(1);
    expect(history[0].query).toBe('hello world');
    expect(history[0].source).toBe('test');
    expect(history[0].timestamp).toBe('2026-01-01T00:00:00.000Z');
  });

  // Test 4: Search history caps at 100 (101st evicts oldest)
  it('should cap search history at 100 entries (evict oldest)', () => {
    // Add 100 entries
    for (let i = 0; i < 100; i++) {
      manager.addSearchEntry(makeEntry({ query: `query-${i}`, timestamp: `2026-01-01T00:00:${String(i).padStart(2, '0')}.000Z` }));
    }

    // Verify we have 100
    expect(manager.getSearchHistory()).toHaveLength(100);
    expect(manager.getSearchHistory()[0].query).toBe('query-0');

    // Add one more (101st)
    manager.addSearchEntry(makeEntry({ query: 'overflow', timestamp: '2026-01-01T00:01:00.000Z' }));

    // Should still be 100, and the oldest (query-0) should be evicted
    const history = manager.getSearchHistory();
    expect(history).toHaveLength(100);
    expect(history[0].query).toBe('query-1');
    expect(history[99].query).toBe('overflow');
  });

  // Test 5: Search history starts empty on fresh state
  it('should start with empty search history on fresh state', () => {
    // Fresh manager (no prior data in store)
    expect(manager.getSearchHistory()).toEqual([]);
  });

  // Test 6: Conversation metadata get/set round-trips
  it('should set and get conversation metadata for notes', () => {
    expect(manager.getConversationForNote('note-1')).toBeNull();

    manager.setConversationForNote('note-1', 'conv-abc');
    expect(manager.getConversationForNote('note-1')).toBe('conv-abc');

    manager.setConversationForNote('note-2', 'conv-xyz');
    expect(manager.getConversationForNote('note-1')).toBe('conv-abc');
    expect(manager.getConversationForNote('note-2')).toBe('conv-xyz');

    // Overwrite
    manager.setConversationForNote('note-1', 'conv-def');
    expect(manager.getConversationForNote('note-1')).toBe('conv-def');
  });

  // Test 7: getAll returns complete state snapshot
  it('should return complete state from getAll()', () => {
    manager.setActiveKB('/kb');
    manager.setActiveProject('proj-1');
    manager.addSearchEntry(makeEntry({ query: 'test' }));
    manager.setConversationForNote('note-1', 'conv-abc');

    const all = manager.getAll();
    expect(all.activeKnowledgeBase).toBe('/kb');
    expect(all.activeOpenCodeProject).toBe('proj-1');
    expect(all.searchHistory).toHaveLength(1);
    expect(all.conversationMetadata).toEqual({ 'note-1': 'conv-abc' });
  });

  // Test 8: clear resets all state
  it('should clear all persisted state', () => {
    manager.setActiveKB('/kb');
    manager.setActiveProject('proj-1');
    manager.addSearchEntry(makeEntry());
    manager.setConversationForNote('note-1', 'conv-abc');

    manager.clear();

    expect(manager.getActiveKB()).toBeNull();
    expect(manager.getActiveProject()).toBeNull();
    expect(manager.getSearchHistory()).toEqual([]);
    expect(manager.getConversationForNote('note-1')).toBeNull();
  });

  // Test 9: clearSearchHistory resets only search history
  it('should clear only search history', () => {
    manager.setActiveKB('/kb');
    manager.addSearchEntry(makeEntry());

    manager.clearSearchHistory();

    expect(manager.getActiveKB()).toBe('/kb');
    expect(manager.getSearchHistory()).toEqual([]);
  });
});