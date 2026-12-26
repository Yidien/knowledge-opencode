import { parseWikiLinks } from '../engine/wikiParser';
import { LinkGraph } from '../engine/linkGraph';
import { ConversationStore } from '../engine/conversationStore';
import { AIConversation, AIMessage, createMessage } from '../types/ai';
import { promises as fs } from 'fs';
import * as path from 'path';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A wiki link detected in AI output. */
export interface DetectedLink {
  target: string;
  alias?: string;
}

/** Suggestion to link to an existing note based on concept mention. */
export interface LinkSuggestion {
  noteId: string;
  noteTitle: string;
}

// ---------------------------------------------------------------------------
// detectWikiLinks
// ---------------------------------------------------------------------------

/**
 * Parse [[wiki-links]] from AI response text and register targets as ghost
 * nodes in the link graph.
 *
 * Does NOT create ghost nodes for targets that already exist as real notes.
 *
 * @param text        - AI response containing potential wiki links
 * @param sourceNote  - Path of the note the AI is discussing
 * @param linkGraph   - The shared LinkGraph to register ghosts into
 * @returns           - List of detected links (target + optional alias)
 */
export function detectWikiLinks(
  text: string,
  sourceNote: string,
  linkGraph: LinkGraph,
): DetectedLink[] {
  if (!text) {
    return [];
  }

  const links = parseWikiLinks(text, sourceNote);
  const detected: DetectedLink[] = [];

  for (const link of links) {
    // Skip if the target already exists as a real note in the graph
    if (linkGraph.hasNode(link.target)) {
      continue;
    }

    detected.push({ target: link.target, alias: link.alias });
  }

  // Register source note with parsed links so unregistered targets appear
  // as ghost nodes in the link graph.
  if (links.length > 0) {
    linkGraph.addNote(sourceNote, links);
  }

  return detected;
}

// ---------------------------------------------------------------------------
// saveToNote
// ---------------------------------------------------------------------------

/**
 * Append (or replace with) an AI response inside a note's `## AI Discussion`
 * section.
 *
 * - `'append'`  — appends a new assistant message (default)
 * - `'new'`     — replaces the entire discussion with a fresh conversation
 *
 * Internally delegates to {@link ConversationStore}.
 *
 * @param notePath   - Relative or absolute path to the note `.md` file
 * @param aiResponse - The AI-generated text to save
 * @param format     - `'append'` or `'new'`
 * @param kbRoot     - Knowledge-base root directory
 */
export async function saveToNote(
  notePath: string,
  aiResponse: string,
  format: 'append' | 'new',
  kbRoot: string,
): Promise<void> {
  const store = new ConversationStore(kbRoot);
  const message: AIMessage = createMessage('assistant', aiResponse);

  if (format === 'new') {
    // Create a fresh conversation, replacing any existing section
    const conv: AIConversation = {
      id: path.basename(notePath, '.md'),
      noteId: notePath,
      messages: [message],
      model: 'ai',
      createdAt: message.timestamp,
      updatedAt: message.timestamp,
    };
    await store.saveConversation(notePath, conv);
  } else {
    // Append to existing (or create if none exists)
    await store.appendMessage(notePath, message);
  }
}

// ---------------------------------------------------------------------------
// createNoteFromConversation
// ---------------------------------------------------------------------------

/**
 * Extract key points from an AI conversation and write a structured Markdown
 * note into the knowledge base.
 *
 * The generated note includes:
 * - Frontmatter with title, source, createdAt, and tags
 * - Each assistant response as an `## AI Response` block
 * - A `## Related Notes` section listing any `[[wiki-links]]` found in the
 *   conversation text
 *
 * @param conversation - The conversation to extract from
 * @param title        - Desired note title
 * @param kbRoot       - Base directory for the knowledge base
 * @returns            - Absolute path to the created note
 */
export async function createNoteFromConversation(
  conversation: AIConversation,
  title: string,
  kbRoot: string,
): Promise<string> {
  const now = new Date().toISOString();
  const lines: string[] = [
    '---',
    `title: "${escapeYamlValue(title)}"`,
    `createdAt: ${now}`,
    `source: ai-conversation`,
    `convId: ${conversation.id}`,
    'tags: [ai-generated]',
    '---',
    '',
    `# ${title}`,
    '',
    '> Generated from AI conversation',
    '',
  ];

  // Extract assistant messages as sections
  for (const msg of conversation.messages) {
    if (msg.role === 'assistant') {
      lines.push('## AI Response');
      lines.push('');
      lines.push(msg.content);
      lines.push('');
    }
  }

  // Collect and reference any wiki links found in the conversation
  const allText = conversation.messages.map((m) => m.content).join('\n');
  const wikiLinks = parseWikiLinks(allText, `${slugify(title)}.md`);
  if (wikiLinks.length > 0) {
    lines.push('## Related Notes');
    lines.push('');
    for (const link of wikiLinks) {
      lines.push(`- [[${link.target}]]`);
    }
    lines.push('');
  }

  const fileName = `${slugify(title)}.md`;
  const filePath = path.join(kbRoot, fileName);
  const content = lines.join('\n');

  await fs.mkdir(kbRoot, { recursive: true });
  await fs.writeFile(filePath, content, 'utf-8');

  return filePath;
}

// ---------------------------------------------------------------------------
// suggestLinking
// ---------------------------------------------------------------------------

/**
 * Check whether AI response text mentions concepts that match an existing
 * (non-ghost) note title, and return suggestions for linking.
 *
 * Matching is case-insensitive and requires the note title to be at least
 * 3 characters long to avoid false positives on short words.
 *
 * @param text      - The AI response or conversation text to scan
 * @param linkGraph - The shared LinkGraph (must contain real notes)
 * @returns         - List of matched existing notes with their titles
 */
export function suggestLinking(
  text: string,
  linkGraph: LinkGraph,
): LinkSuggestion[] {
  if (!text) {
    return [];
  }

  const suggestions: LinkSuggestion[] = [];
  const allNodes = linkGraph.getAllNodes();

  for (const node of allNodes) {
    if (node.isGhost) {
      continue;
    }

    const title = node.title || node.id;
    if (title.length < 3) {
      continue;
    }

    // Case-insensitive exact match for note mentions in the text
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    if (regex.test(text)) {
      suggestions.push({ noteId: node.id, noteTitle: title });
    }
  }

  return suggestions;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Convert a string to a filesystem-safe slug. */
function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-+/g, '-') || 'untitled'
  );
}

/** Minimal YAML string value escaping (for frontmatter). */
function escapeYamlValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
