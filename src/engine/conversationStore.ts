import * as fs from 'fs/promises';
import * as path from 'path';
import { AIConversation, AIMessage, createConversation } from '../types/ai';
import { extractFrontmatter, hasFrontmatter } from './frontmatter';

// ── Markdown format helpers ──────────────────────────────────────────────

const AI_DISCUSSION_HEADER = '## AI Discussion';

interface ParsedDiscussion {
  /** Full line range [startLine, endLine] (1-based) in the file. endLine is inclusive. */
  range: { start: number; end: number };
  model: string;
  lastUpdated: string;
  messages: AIMessage[];
}

/**
 * Serialize an AIConversation into the ## AI Discussion markdown block text.
 */
function serializeDiscussion(conversation: AIConversation): string {
  const lines: string[] = [];
  lines.push(AI_DISCUSSION_HEADER);
  lines.push('');
  lines.push(`**Model**: ${conversation.model}`);
  lines.push(`**Last Updated**: ${conversation.updatedAt}`);
  lines.push('');

  for (const msg of conversation.messages) {
    const roleLabel = msg.role === 'user' ? 'User' : 'AI';
    lines.push(`### ${roleLabel} (${msg.timestamp})`);
    lines.push(msg.content);
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

/**
 * Try to parse an existing `## AI Discussion` section from markdown content.
 * Returns null if no section found or parsing fails.
 */
function parseDiscussion(content: string): ParsedDiscussion | null {
  const lines = content.split('\n');

  // Find the ## AI Discussion header
  let headerLine = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === AI_DISCUSSION_HEADER) {
      headerLine = i;
      break;
    }
  }

  if (headerLine === -1) {
    return null;
  }

  // Find the end: next ## header (including the header line itself) or end of file
  let endLine = lines.length - 1;
  for (let i = headerLine + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) {
      endLine = i - 1;
      break;
    }
  }

  // Extract the section text
  const sectionLines = lines.slice(headerLine, endLine + 1);
  const sectionText = sectionLines.join('\n');

  // Parse model and lastUpdated from the **Key**: value lines
  const modelMatch = sectionText.match(/\*\*Model\*\*:\s*(.+)/);
  const updatedMatch = sectionText.match(/\*\*Last Updated\*\*:\s*(.+)/);

  if (!modelMatch || !updatedMatch) {
    return null;
  }

  const model = modelMatch[1].trim();
  const lastUpdated = updatedMatch[1].trim();

  // Parse messages: each starts with ### User (...) or ### AI (...)
  const messages: AIMessage[] = [];
  const messageRegex = /^### (User|AI) \((.+)\)$/;
  let i = 2; // skip header line and blank line, plus **Model** and **Last Updated** lines
  // Actually find where messages start: after the metadata blank line
  for (; i < sectionLines.length; i++) {
    if (sectionLines[i].trim() === '' && i >= 2) {
      // Found the blank separating metadata from messages
      i++;
      break;
    }
  }

  while (i < sectionLines.length) {
    const line = sectionLines[i];
    const msgMatch = line.match(messageRegex);
    if (!msgMatch) {
      // Skip non-matching lines (could be trailing blank)
      i++;
      continue;
    }

    const role: 'user' | 'assistant' = msgMatch[1] === 'User' ? 'user' : 'assistant';
    const timestamp = msgMatch[2];

    // Gather content lines until next message header or end of section
    const contentLines: string[] = [];
    i++;
    while (i < sectionLines.length) {
      const nextLine = sectionLines[i];
      if (messageRegex.test(nextLine)) {
        break;
      }
      contentLines.push(nextLine);
      i++;
    }

    // Trim trailing blank lines from content
    while (contentLines.length > 0 && contentLines[contentLines.length - 1].trim() === '') {
      contentLines.pop();
    }

    messages.push({
      role,
      content: contentLines.join('\n'),
      timestamp,
    });
  }

  return {
    range: { start: headerLine + 1, end: endLine + 1 },
    model,
    lastUpdated,
    messages,
  };
}

/**
 * Serialize frontmatter object back into a YAML string block (---/---).
 * Preserves existing keys and adds/overwrites new ones.
 */
function serializeFrontmatter(fm: Record<string, unknown>): string {
  const lines: string[] = ['---'];

  for (const [key, value] of Object.entries(fm)) {
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${key}: []`);
      } else if (value.every(v => typeof v === 'string' && !v.includes(','))) {
        // Inline array
        lines.push(`${key}: [${value.join(', ')}]`);
      } else {
        // List format
        lines.push(`${key}:`);
        for (const item of value) {
          lines.push(`  - ${item}`);
        }
      }
    } else if (typeof value === 'string') {
      lines.push(`${key}: ${value}`);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      lines.push(`${key}: ${value}`);
    } else if (value === null) {
      lines.push(`${key}: null`);
    }
  }

  lines.push('---');
  return lines.join('\n') + '\n';
}

// ── ConversationStore ────────────────────────────────────────────────────

/** Per-file write lock for concurrent write queueing. */
interface WriteQueue {
  queue: Array<() => Promise<void>>;
  processing: boolean;
}

export class ConversationStore {
  private kbRoot: string;
  private writeQueues = new Map<string, WriteQueue>();

  constructor(kbRoot: string) {
    this.kbRoot = kbRoot;
  }

  /** Resolve a notePath relative to kbRoot if not already absolute. */
  private resolvePath(notePath: string): string {
    if (path.isAbsolute(notePath)) {
      return notePath;
    }
    return path.resolve(this.kbRoot, notePath);
  }

  /**
   * Save a full conversation to a note's markdown file.
   * Replaces any existing ## AI Discussion section or appends one.
   */
  async saveConversation(notePath: string, conversation: AIConversation): Promise<void> {
    return this.enqueueWrite(notePath, async () => {
      await this.doSaveConversation(notePath, conversation);
    });
  }

  private async doSaveConversation(notePath: string, conversation: AIConversation): Promise<void> {
    const resolved = this.resolvePath(notePath);
    const discussionBlock = serializeDiscussion(conversation);

    let content: string;
    try {
      content = await fs.readFile(resolved, 'utf-8');
    } catch {
      // File doesn't exist, create new
      content = discussionBlock;
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, content, 'utf-8');
      // Update frontmatter for new file
      await this.doUpdateFrontmatter(notePath, conversation.id);
      return;
    }

    const lines = content.split('\n');
    const parsed = parseDiscussion(content);

    if (parsed) {
      // Replace existing discussion section
      const before = lines.slice(0, parsed.range.start - 1);
      const after = lines.slice(parsed.range.end);
      const newContent = [...before, ...discussionBlock.split('\n')];
      if (after.length > 0 && after[0] !== '') {
        newContent.push(''); // Ensure separation from next section
      }
      newContent.push(...after);
      content = newContent.join('\n');
    } else {
      // No existing discussion section — append
      const trimmed = content.trimEnd();
      const separator = trimmed.endsWith('\n') ? '\n' : '\n\n';
      content = trimmed + separator + discussionBlock;
    }

    await fs.writeFile(resolved, content, 'utf-8');
    await this.doUpdateFrontmatter(notePath, conversation.id);
  }

  /**
   * Load a conversation from a note's markdown file.
   * Returns null if no ## AI Discussion section exists.
   */
  async loadConversation(notePath: string): Promise<AIConversation | null> {
    const resolved = this.resolvePath(notePath);

    let content: string;
    try {
      content = await fs.readFile(resolved, 'utf-8');
    } catch {
      return null;
    }

    const parsed = parseDiscussion(content);
    if (!parsed) {
      return null;
    }

    return {
      id: path.basename(notePath, '.md'),
      noteId: notePath,
      messages: parsed.messages,
      model: parsed.model,
      createdAt: parsed.lastUpdated,
      updatedAt: parsed.lastUpdated,
    };
  }

  /**
   * Append a single message to an existing conversation.
   * If no conversation exists, creates a new one.
   */
  async appendMessage(notePath: string, message: AIMessage): Promise<void> {
    return this.enqueueWrite(notePath, async () => {
      const resolved = this.resolvePath(notePath);

      let content: string;
      try {
        content = await fs.readFile(resolved, 'utf-8');
      } catch {
        // File doesn't exist, create a new conversation
        const conv = createConversation({
          id: path.basename(notePath, '.md'),
          noteId: notePath,
          initialMessage: message.content,
        });
        // Override the auto-generated message timestamp with the provided one
        conv.messages[0] = message;
        conv.updatedAt = message.timestamp;
        await this.doSaveConversation(notePath, conv);
        return;
      }

      const parsed = parseDiscussion(content);
      const lines = content.split('\n');

      if (!parsed) {
        // No discussion exists, create new conversation
        const conv = createConversation({
          id: path.basename(notePath, '.md'),
          noteId: notePath,
        });
        conv.messages = [message];
        conv.updatedAt = message.timestamp;
        await this.doSaveConversation(notePath, conv);
        return;
      }

      // Append the message to the existing discussion block
      const roleLabel = message.role === 'user' ? 'User' : 'AI';
      const messageBlock = `### ${roleLabel} (${message.timestamp})\n${message.content}\n`;

      // Update the **Last Updated** line
      const before = lines.slice(0, parsed.range.start - 1);
      const sectionLines = lines.slice(parsed.range.start - 1, parsed.range.end);
      const after = lines.slice(parsed.range.end);

      const updatedSectionLines = sectionLines.map(line => {
        if (/^\*\*Last Updated\*\*:/.test(line)) {
          return `**Last Updated**: ${message.timestamp}`;
        }
        return line;
      });

      // Append message to the section
      const newContent = [
        ...before,
        ...updatedSectionLines,
        messageBlock,
        ...after,
      ].join('\n');

      await fs.writeFile(resolved, newContent, 'utf-8');
      await this.doUpdateFrontmatter(notePath, path.basename(notePath, '.md'));
    });
  }

  /**
   * Update the note's frontmatter with a lastDiscussion timestamp.
   * Creates frontmatter if it doesn't exist.
   */
  private async updateFrontmatter(notePath: string, conversationId: string): Promise<void> {
    return this.enqueueWrite(notePath, async () => {
      await this.doUpdateFrontmatter(notePath, conversationId);
    });
  }

  private async doUpdateFrontmatter(notePath: string, conversationId: string): Promise<void> {
    const resolved = this.resolvePath(notePath);

    let content: string;
    try {
      content = await fs.readFile(resolved, 'utf-8');
    } catch {
      return; // No file, nothing to update
    }

    const now = new Date().toISOString();

    if (hasFrontmatter(content)) {
      // Replace existing frontmatter
      const fm = extractFrontmatter(content);
      const fmBlock = content.match(/^---\s*\n[\s\S]*?\n---/);
      if (!fmBlock) return;

      const fmEnd = fmBlock.index! + fmBlock[0].length;
      const body = content.slice(fmEnd);

      const updatedFm: Record<string, unknown> = fm ? { ...fm } : {};
      updatedFm.lastDiscussion = now;
      const newFmBlock = serializeFrontmatter(updatedFm);

      await fs.writeFile(resolved, newFmBlock + body, 'utf-8');
    } else {
      // Create new frontmatter
      const fm: Record<string, unknown> = {
        lastDiscussion: now,
        tags: [] as string[],
      };
      const newContent = serializeFrontmatter(fm) + content;
      await fs.writeFile(resolved, newContent, 'utf-8');
    }
  }

  // ── Concurrency: write queue ──────────────────────────────────────────

  /**
   * Enqueue a write operation per file. Resolves when the operation completes.
   * Ensures serial writes per file (last-write-wins for conflict resolution).
   */
  private async enqueueWrite(notePath: string, fn: () => Promise<void>): Promise<void> {
    const resolved = this.resolvePath(notePath);

    let q = this.writeQueues.get(resolved);
    if (!q) {
      q = { queue: [], processing: false };
      this.writeQueues.set(resolved, q);
    }

    return new Promise<void>((resolve, reject) => {
      q!.queue.push(async () => {
        try {
          await fn();
          resolve();
        } catch (e) {
          reject(e);
        }
      });

      if (!q!.processing) {
        this.processQueue(resolved, q!);
      }
    });
  }

  private async processQueue(notePath: string, q: WriteQueue): Promise<void> {
    q.processing = true;
    while (q.queue.length > 0) {
      const next = q.queue.shift()!;
      await next();
    }
    q.processing = false;
    this.writeQueues.delete(notePath);
  }
}
