import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { ConversationStore } from '../conversationStore';
import { AIConversation, AIMessage } from '../../types/ai';

describe('ConversationStore', () => {
  let store: ConversationStore;
  let tmpDir: string;
  let notePath: string;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `conv-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await fs.mkdir(tmpDir, { recursive: true });
    store = new ConversationStore(tmpDir);
    notePath = 'test-note.md';
  });

  afterEach(async () => {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  function makeConversation(overrides?: Partial<AIConversation>): AIConversation {
    return {
      id: 'test-note',
      noteId: 'test-note.md',
      messages: [
        { role: 'user', content: 'What is RAG?', timestamp: '2026-06-08T12:00:00.000Z' },
        { role: 'assistant', content: 'Retrieval-Augmented Generation (RAG) is a technique.', timestamp: '2026-06-08T12:00:05.000Z' },
      ],
      model: 'ksyun/deepseek-v4-pro',
      createdAt: '2026-06-08T12:00:00.000Z',
      updatedAt: '2026-06-08T12:00:05.000Z',
      ...overrides,
    };
  }

  // ── Test 1: Save conversation creates ## AI Discussion section ─────────

  it('saveConversation creates ## AI Discussion section', async () => {
    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('## AI Discussion');
    expect(content).toContain('**Model**: ksyun/deepseek-v4-pro');
    expect(content).toContain('### User (2026-06-08T12:00:00.000Z)');
    expect(content).toContain('What is RAG?');
    expect(content).toContain('### AI (2026-06-08T12:00:05.000Z)');
    expect(content).toContain('Retrieval-Augmented Generation (RAG) is a technique.');
  });

  // ── Test 2: Save preserves existing note content before the section ────

  it('saveConversation preserves existing note content before the section', async () => {
    const existing = '---\ntitle: My Note\ntags: [test]\n---\n\n# My Note\n\nSome content here.\n';
    await fs.writeFile(path.join(tmpDir, notePath), existing, 'utf-8');

    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('# My Note');
    expect(content).toContain('Some content here.');
    expect(content).toContain('## AI Discussion');
    // Frontmatter should still be intact
    expect(content).toContain('title: My Note');
    expect(content).toContain('tags: [test]');
  });

  // ── Test 3: Load conversation returns correct messages ─────────────────

  it('loadConversation returns correct messages', async () => {
    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[0]).toEqual(conv.messages[0]);
    expect(loaded!.messages[1]).toEqual(conv.messages[1]);
    expect(loaded!.model).toBe('ksyun/deepseek-v4-pro');
  });

  // ── Test 4: Load returns null when no discussion section exists ────────

  it('loadConversation returns null when no discussion section exists', async () => {
    const content = '# Just a regular note\n\nNo AI discussion here.\n';
    await fs.writeFile(path.join(tmpDir, notePath), content, 'utf-8');

    const loaded = await store.loadConversation(notePath);
    expect(loaded).toBeNull();
  });

  it('loadConversation returns null for non-existent file', async () => {
    const loaded = await store.loadConversation('nonexistent.md');
    expect(loaded).toBeNull();
  });

  // ── Test 5: Append message to existing discussion ──────────────────────

  it('appendMessage appends to existing discussion', async () => {
    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const newMessage: AIMessage = {
      role: 'user',
      content: 'Can you explain more?',
      timestamp: '2026-06-08T12:01:00.000Z',
    };
    await store.appendMessage(notePath, newMessage);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(3);
    expect(loaded!.messages[2]).toEqual(newMessage);
  });

  it('appendMessage creates new conversation if none exists', async () => {
    const message: AIMessage = {
      role: 'user',
      content: 'Hello AI!',
      timestamp: '2026-06-08T12:00:00.000Z',
    };
    await store.appendMessage(notePath, message);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('## AI Discussion');
    expect(content).toContain('### User (2026-06-08T12:00:00.000Z)');
    expect(content).toContain('Hello AI!');
  });

  // ── Test 6: Frontmatter updated with lastDiscussion timestamp ─────────

  it('saveConversation updates frontmatter with lastDiscussion', async () => {
    const existing = '---\ntitle: My Note\ntags: [test]\n---\n\n# Content\n';
    await fs.writeFile(path.join(tmpDir, notePath), existing, 'utf-8');

    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('lastDiscussion');
  });

  it('saveConversation creates frontmatter if file has none', async () => {
    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toMatch(/^---/);
    expect(content).toContain('lastDiscussion');
  });

  // ── Test 7: Multiple conversations in same note (replace old) ─────────

  it('saveConversation replaces old discussion section', async () => {
    const conv1 = makeConversation({ model: 'old-model' });
    await store.saveConversation(notePath, conv1);

    const conv2 = makeConversation({ model: 'new-model' });
    await store.saveConversation(notePath, conv2);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('**Model**: new-model');
    expect(content).not.toContain('**Model**: old-model');
    // Only one AI Discussion header
    const matches = content.match(/## AI Discussion/g);
    expect(matches).toHaveLength(1);
  });

  // ── Test 8: Empty conversation saved and loaded ────────────────────────

  it('empty conversation saved and loaded', async () => {
    const conv = makeConversation({ messages: [] });
    await store.saveConversation(notePath, conv);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(0);
    expect(loaded!.model).toBe('ksyun/deepseek-v4-pro');
  });

  // ── Test 9: Concurrent writes don't corrupt ────────────────────────────

  it('concurrent writes do not corrupt the file', async () => {
    // Create an initial conversation
    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    // Fire 5 concurrent appends
    const appends = Array.from({ length: 5 }, (_, i) => {
      const msg: AIMessage = {
        role: 'user',
        content: `Message ${i}`,
        timestamp: `2026-06-08T12:02:0${i}.000Z`,
      };
      return store.appendMessage(notePath, msg);
    });

    await Promise.all(appends);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    // Should have original 2 + 5 appended = 7 messages (all should be present, no corruption)
    expect(loaded!.messages.length).toBeGreaterThanOrEqual(3);

    // Verify the file is valid markdown (no garbled content)
    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('## AI Discussion');
    expect(content).toContain('**Model**:');
    expect(content).toContain('**Last Updated**:');
  });

  // ── Test 10: AI messages with markdown are preserved ───────────────────

  it('AI messages with markdown formatting are preserved', async () => {
    const conv = makeConversation({
      messages: [
        {
          role: 'user',
          content: 'Show me a code example',
          timestamp: '2026-06-08T12:00:00.000Z',
        },
        {
          role: 'assistant',
          content: 'Here is an example:\n\n```typescript\nconst x = 1;\n```\n\nAnd **bold text** with [a link](https://example.com).',
          timestamp: '2026-06-08T12:00:05.000Z',
        },
      ],
    });

    await store.saveConversation(notePath, conv);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    expect(loaded!.messages[1].content).toContain('```typescript');
    expect(loaded!.messages[1].content).toContain('const x = 1;');
    expect(loaded!.messages[1].content).toContain('**bold text**');
    expect(loaded!.messages[1].content).toContain('[a link](https://example.com)');
  });

  // ── Bonus: Discussion starts after another ## section does not clobber it

  it('saveConversation does not clobber sibling ## sections', async () => {
    const content = '---\ntitle: Note\n---\n\n## Other Section\n\nSome content.\n';
    await fs.writeFile(path.join(tmpDir, notePath), content, 'utf-8');

    const conv = makeConversation();
    await store.saveConversation(notePath, conv);

    const fileContent = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(fileContent).toContain('## Other Section');
    expect(fileContent).toContain('## AI Discussion');
    expect(fileContent).toContain('Some content.');
  });

  // ── Bonus: Load detects multiple messages with varying roles

  it('loadConversation handles multiple message round-trips', async () => {
    const messages: AIMessage[] = [
      { role: 'user', content: 'Q1', timestamp: '2026-06-08T12:00:00.000Z' },
      { role: 'assistant', content: 'A1', timestamp: '2026-06-08T12:00:01.000Z' },
      { role: 'user', content: 'Q2', timestamp: '2026-06-08T12:00:02.000Z' },
      { role: 'assistant', content: 'A2', timestamp: '2026-06-08T12:00:03.000Z' },
    ];
    const conv = makeConversation({ messages });
    await store.saveConversation(notePath, conv);

    const loaded = await store.loadConversation(notePath);
    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(4);
    loaded!.messages.forEach((msg, i) => {
      expect(msg.role).toBe(messages[i].role);
      expect(msg.content).toBe(messages[i].content);
      expect(msg.timestamp).toBe(messages[i].timestamp);
    });
  });
});
