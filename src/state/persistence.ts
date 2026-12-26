import * as vscode from 'vscode';
import type { ContextMode } from '../integration/contextSwitcher';

const STORAGE_KEY_PREFIX = 'knowledgeOpencode.';
const MAX_SEARCH_HISTORY = 100;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SearchHistoryEntry {
  query: string;
  source: string;
  timestamp: string;
}

export interface PersistedState {
  activeKnowledgeBase: string | null;
  activeOpenCodeProject: string | null;
  searchHistory: SearchHistoryEntry[];
  conversationMetadata: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Key helpers
// ---------------------------------------------------------------------------

function key(name: string): string {
  return `${STORAGE_KEY_PREFIX}${name}`;
}

// ---------------------------------------------------------------------------
// StateManager
// ---------------------------------------------------------------------------

export class StateManager {
  constructor(private globalState: vscode.ExtensionContext['globalState']) {}

  // -- Knowledge base -------------------------------------------------------

  getActiveKB(): string | null {
    return this.globalState.get<string | null>(key('activeKB')) ?? null;
  }

  setActiveKB(path: string | null): void {
    this.globalState.update(key('activeKB'), path);
  }

  // -- OpenCode project -----------------------------------------------------

  getActiveProject(): string | null {
    return this.globalState.get<string | null>(key('activeProject')) ?? null;
  }

  setActiveProject(id: string | null): void {
    this.globalState.update(key('activeProject'), id);
  }

  // -- Context mode ---------------------------------------------------------

  getActiveMode(): ContextMode | null {
    return this.globalState.get<ContextMode | null>(key('activeMode')) ?? null;
  }

  setActiveMode(mode: ContextMode): void {
    this.globalState.update(key('activeMode'), mode);
  }

  // -- Search history -------------------------------------------------------

  getSearchHistory(): SearchHistoryEntry[] {
    return this.globalState.get<SearchHistoryEntry[]>(key('searchHistory')) ?? [];
  }

  addSearchEntry(entry: SearchHistoryEntry): void {
    const history = this.getSearchHistory();
    history.push(entry);
    if (history.length > MAX_SEARCH_HISTORY) {
      history.splice(0, history.length - MAX_SEARCH_HISTORY);
    }
    this.globalState.update(key('searchHistory'), history);
  }

  clearSearchHistory(): void {
    this.globalState.update(key('searchHistory'), []);
  }

  // -- Conversation metadata ------------------------------------------------

  getConversationForNote(noteId: string): string | null {
    const meta = this.globalState.get<Record<string, string>>(key('conversationMetadata')) ?? {};
    return meta[noteId] ?? null;
  }

  setConversationForNote(noteId: string, conversationId: string): void {
    const meta = this.globalState.get<Record<string, string>>(key('conversationMetadata')) ?? {};
    meta[noteId] = conversationId;
    this.globalState.update(key('conversationMetadata'), meta);
  }

  // -- Bulk operations ------------------------------------------------------

  getAll(): PersistedState {
    return {
      activeKnowledgeBase: this.getActiveKB(),
      activeOpenCodeProject: this.getActiveProject(),
      searchHistory: this.getSearchHistory(),
      conversationMetadata:
        this.globalState.get<Record<string, string>>(key('conversationMetadata')) ?? {},
    };
  }

  clear(): void {
    this.globalState.update(key('activeKB'), undefined);
    this.globalState.update(key('activeProject'), undefined);
    this.globalState.update(key('activeMode'), undefined);
    this.globalState.update(key('searchHistory'), []);
    this.globalState.update(key('conversationMetadata'), {});
  }
}
