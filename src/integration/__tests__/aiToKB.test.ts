import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  detectWikiLinks,
  saveToNote,
  createNoteFromConversation,
  suggestLinking,
  DetectedLink,
  LinkSuggestion,
} from '../aiToKB';
import { LinkGraph } from '../../engine/linkGraph';
import { AIConversation, AIMessage } from '../../types/ai';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeConversation(overrides?: Partial<AIConversation>): AIConversation {
  return {
    id: 'test-conv',
    noteId: 'test-note.md',
    messages: [
      {
        role: 'user',
        content: 'Explain TypeScript generics',
        timestamp: '2026-06-08T12:00:00.000Z',
      },
      {
        role: 'assistant',
        content:
          'TypeScript generics allow you to write reusable code that works with any type. See also [[React Hooks]] and [[CSS Grid]].',
        timestamp: '2026-06-08T12:00:05.000Z',
      },
      {
        role: 'user',
        content: 'What about arrow functions?',
        timestamp: '2026-06-08T12:01:00.000Z',
      },
      {
        role: 'assistant',
        content:
          'Arrow functions provide a concise syntax for writing functions in JavaScript/TypeScript.',
        timestamp: '2026-06-08T12:01:15.000Z',
      },
    ],
    model: 'ksyun/deepseek-v4-pro',
    createdAt: '2026-06-08T12:00:00.000Z',
    updatedAt: '2026-06-08T12:01:15.000Z',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// detectWikiLinks
// ---------------------------------------------------------------------------

describe('detectWikiLinks', () => {
  let linkGraph: LinkGraph;

  beforeEach(() => {
    linkGraph = new LinkGraph();
  });

  it('detects wiki links in AI output and creates ghost links', () => {
    const text = 'I think you should look at [[React Hooks]] and [[TypeScript Generics]].';
    const detected = detectWikiLinks(text, 'source-note.md', linkGraph);

    expect(detected).toHaveLength(2);
    expect(detected[0]).toEqual({ target: 'React Hooks', alias: undefined });
    expect(detected[1]).toEqual({ target: 'TypeScript Generics', alias: undefined });

    // Ghosts should be registered in the link graph
    const ghosts = linkGraph.getGhosts();
    expect(ghosts).toHaveLength(2);
    expect(ghosts.map((g) => g.id).sort()).toEqual([
      'React Hooks',
      'TypeScript Generics',
    ]);
  });

  it('detects wiki links with aliases', () => {
    const text = 'Check [[React Hooks|useEffect basics]] and [[TypeScript|TS]].';
    const detected = detectWikiLinks(text, 'note.md', linkGraph);

    expect(detected).toHaveLength(2);
    expect(detected[0]).toEqual({
      target: 'React Hooks',
      alias: 'useEffect basics',
    });
    expect(detected[1]).toEqual({ target: 'TypeScript', alias: 'TS' });
  });

  it('handles multiple wiki links in same response', () => {
    const text = `Here are several topics:
- [[A]]
- [[B]]
- [[C]]
- [[D]]
- [[E]]`;

    const detected = detectWikiLinks(text, 'note.md', linkGraph);
    expect(detected).toHaveLength(5);

    const ghosts = linkGraph.getGhosts();
    expect(ghosts).toHaveLength(5);
  });

  it('returns no ghosts when text has no wiki links', () => {
    const text = 'This is just a plain text response with no wiki links.';
    const detected = detectWikiLinks(text, 'note.md', linkGraph);

    expect(detected).toHaveLength(0);
    expect(linkGraph.getGhosts()).toHaveLength(0);
  });

  it('handles empty AI output gracefully', () => {
    const detected = detectWikiLinks('', 'note.md', linkGraph);
    expect(detected).toHaveLength(0);
    expect(linkGraph.getGhosts()).toHaveLength(0);
  });

  it('does not create ghost for already-existing real note', () => {
    // Pre-register a real note in the graph
    linkGraph.addNote('React Hooks', [], 'React Hooks');

    const text = 'See [[React Hooks]] for details.';
    const detected = detectWikiLinks(text, 'note.md', linkGraph);

    // Should NOT return React Hooks because it already exists as a real note
    expect(detected).toHaveLength(0);
    expect(linkGraph.getGhosts()).toHaveLength(0);
    expect(linkGraph.hasNode('React Hooks')).toBe(true);
  });

  it('detects wiki links with heading anchors', () => {
    const text = 'See [[React Hooks#useEffect]] for the effect hook.';
    const detected = detectWikiLinks(text, 'note.md', linkGraph);

    expect(detected).toHaveLength(1);
    expect(detected[0].target).toBe('React Hooks');
  });
});

// ---------------------------------------------------------------------------
// saveToNote
// ---------------------------------------------------------------------------

describe('saveToNote', () => {
  let tmpDir: string;
  let notePath: string;

  beforeEach(async () => {
    tmpDir = path.join(
      os.tmpdir(),
      `aiToKB-save-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await fs.mkdir(tmpDir, { recursive: true });
    notePath = 'ai-note.md';
  });

  afterEach(async () => {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('appends AI response with ## AI Discussion section', async () => {
    await saveToNote(notePath, 'RAG is a technique to ground LLMs in external data.', 'append', tmpDir);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('## AI Discussion');
    expect(content).toContain('**Model**:');
    expect(content).toContain('### AI (');
    expect(content).toContain('RAG is a technique to ground LLMs in external data.');
  });

  it('appends multiple AI responses correctly', async () => {
    await saveToNote(notePath, 'First AI response.', 'append', tmpDir);
    await saveToNote(notePath, 'Second AI response.', 'append', tmpDir);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('First AI response.');
    expect(content).toContain('Second AI response.');
    // Only one AI Discussion header
    const matches = content.match(/## AI Discussion/g);
    expect(matches).toHaveLength(1);
  });

  it("preserves existing note content when appending", async () => {
    const existing = '---\ntitle: My Note\ntags: [research]\n---\n\n# My Note\n\nSome body text.\n';
    const fullPath = path.join(tmpDir, notePath);
    await fs.writeFile(fullPath, existing, 'utf-8');

    await saveToNote(notePath, 'AI insight here.', 'append', tmpDir);

    const content = await fs.readFile(fullPath, 'utf-8');
    expect(content).toContain('# My Note');
    expect(content).toContain('Some body text.');
    expect(content).toContain('## AI Discussion');
    expect(content).toContain('AI insight here.');
    expect(content).toContain('title: My Note');
  });

  it("'new' format replaces existing discussion", async () => {
    // First save with append
    await saveToNote(notePath, 'Old AI content.', 'append', tmpDir);

    // Then replace with new
    await saveToNote(notePath, 'Fresh AI content.', 'new', tmpDir);

    const content = await fs.readFile(path.join(tmpDir, notePath), 'utf-8');
    expect(content).toContain('Fresh AI content.');
    expect(content).not.toContain('Old AI content.');
    const matches = content.match(/## AI Discussion/g);
    expect(matches).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// createNoteFromConversation
// ---------------------------------------------------------------------------

describe('createNoteFromConversation', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = path.join(
      os.tmpdir(),
      `aiToKB-create-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await fs.mkdir(tmpDir, { recursive: true });
  });

  afterEach(async () => {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('creates a structured note from conversation with frontmatter', async () => {
    const conv = makeConversation();
    const filePath = await createNoteFromConversation(conv, 'TypeScript Lessons', tmpDir);

    expect(filePath).toContain('typescript-lessons.md');

    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toContain('title: "TypeScript Lessons"');
    expect(content).toContain('source: ai-conversation');
    expect(content).toContain('tags: [ai-generated]');
    expect(content).toContain('# TypeScript Lessons');
    expect(content).toContain('> Generated from AI conversation');
  });

  it('includes assistant responses as AI Response sections', async () => {
    const conv = makeConversation();
    const filePath = await createNoteFromConversation(conv, 'Test Note', tmpDir);

    const content = await fs.readFile(filePath, 'utf-8');
    // Each assistant message should have a section
    const sections = content.match(/## AI Response/g);
    // 2 assistant messages in test data
    expect(sections).toHaveLength(2);
    expect(content).toContain('TypeScript generics allow you to write reusable code');
    expect(content).toContain('Arrow functions provide a concise syntax');
  });

  it('includes Related Notes section with wiki links found in conversation', async () => {
    const conv = makeConversation();
    const filePath = await createNoteFromConversation(conv, 'TS Study', tmpDir);

    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toContain('## Related Notes');
    expect(content).toContain('- [[React Hooks]]');
    expect(content).toContain('- [[CSS Grid]]');
  });

  it('does not include Related Notes section when no wiki links exist', async () => {
    const conv = makeConversation({
      messages: [
        {
          role: 'user',
          content: 'Hello',
          timestamp: '2026-06-08T12:00:00.000Z',
        },
        {
          role: 'assistant',
          content: 'Hi there!',
          timestamp: '2026-06-08T12:00:01.000Z',
        },
      ],
    });
    const filePath = await createNoteFromConversation(conv, 'Simple Chat', tmpDir);

    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).not.toContain('## Related Notes');
  });

  it('handles conversation with empty messages', async () => {
    const conv = makeConversation({ messages: [] });
    const filePath = await createNoteFromConversation(conv, 'Empty Chat', tmpDir);

    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toContain('# Empty Chat');
    expect(content).toContain('source: ai-conversation');
  });

  it('sanitizes special characters in title for filename', async () => {
    const conv = makeConversation({ messages: [] });
    const filePath = await createNoteFromConversation(conv, 'Test: @#$%^&*() Note', tmpDir);

    // Filename should be slugified
    expect(filePath).toContain('test-note');
    expect(filePath).not.toContain('@');

    const content = await fs.readFile(filePath, 'utf-8');
    // Title in frontmatter and H1 should be intact
    expect(content).toContain('title: "Test: @#$%^&*() Note"');
    expect(content).toContain('# Test: @#$%^&*() Note');
  });
});

// ---------------------------------------------------------------------------
// suggestLinking
// ---------------------------------------------------------------------------

describe('suggestLinking', () => {
  let linkGraph: LinkGraph;

  beforeEach(() => {
    linkGraph = new LinkGraph();
    // Register real notes
    linkGraph.addNote(
      'react-hooks.md',
      [],
      'React Hooks',
    );
    linkGraph.addNote(
      'typescript-generics.md',
      [],
      'TypeScript Generics',
    );
    linkGraph.addNote(
      'css-grid.md',
      [],
      'CSS Grid',
    );
  });

  it('suggests linking when AI text mentions existing note title', () => {
    const text = 'You should learn about TypeScript Generics before diving into React Hooks.';
    const suggestions = suggestLinking(text, linkGraph);

    expect(suggestions).toHaveLength(2);
    expect(suggestions.map((s) => s.noteTitle).sort()).toEqual([
      'React Hooks',
      'TypeScript Generics',
    ]);
  });

  it('matches case-insensitively', () => {
    const text = 'React hooks are very useful. TYPESCRIPT GENERICS too.';
    const suggestions = suggestLinking(text, linkGraph);

    expect(suggestions).toHaveLength(2);
  });

  it('does not suggest ghost nodes', () => {
    // Create a fresh graph with one real note and one ghost
    const freshGraph = new LinkGraph();
    freshGraph.addNote('real-note.md', [], 'Real Note');
    // Create a ghost via wiki link detection — source note links to Ghost Note,
    // but Ghost Note is never added as a real note → it appears as a ghost
    detectWikiLinks('[[Ghost Note]] is useful.', 'source.md', freshGraph);

    const text = 'I was reading about Real Note and Ghost Note.';
    const suggestions = suggestLinking(text, freshGraph);

    // Only Real Note should be suggested; Ghost Note is a ghost and skipped
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].noteTitle).toBe('Real Note');
  });

  it('returns empty array for empty text input', () => {
    const suggestions = suggestLinking('', linkGraph);
    expect(suggestions).toHaveLength(0);
  });

  it('does not match very short titles (less than 3 chars)', () => {
    const g = new LinkGraph();
    g.addNote('a.md', [], 'AB'); // 2 chars — too short

    const suggestions = suggestLinking('This is about AB concept.', g);
    expect(suggestions).toHaveLength(0);
  });

  it('returns empty array when no matches found', () => {
    const text = 'This text mentions nothing in the known notes list.';
    const suggestions = suggestLinking(text, linkGraph);
    // Actually, wait — 'CSS Grid' is a known note, but it's not in the text.
    // Let's make sure none of the registered titles appear
    const text2 = 'Completely unrelated content about Python decorators.';
    const suggestions2 = suggestLinking(text2, linkGraph);
    expect(suggestions2).toHaveLength(0);
  });
});
