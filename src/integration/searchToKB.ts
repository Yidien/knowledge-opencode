import { promises as fs } from 'fs';
import * as path from 'path';
import type { SearchResult } from '../types/search';

export interface SaveResult {
  success: boolean;
  path: string;
  conflict?: boolean;
  existingPath?: string;
}

const RESEARCH_DIR = 'research';
const FRONTMATTER_TAGS = ['research-note'];

/**
 * Sanitize a string into a filesystem-safe slug.
 * Lowercase, replace non-alphanumeric with hyphens, collapse hyphens.
 * Preserves CJK characters.
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    || 'untitled';
}

/**
 * Build YAML frontmatter block from search result metadata.
 */
export function buildFrontmatter(result: SearchResult, query: string, savedAt: string): string {
  const lines = [
    '---',
    `source: ${result.source}`,
    `url: ${result.url}`,
    `savedAt: ${savedAt}`,
    `tags: [${FRONTMATTER_TAGS.join(', ')}]`,
    `query: ${query}`
  ];
  if (result.date) {
    lines.splice(4, 0, `date: ${result.date}`);
  }
  return lines.join('\n') + '\n---\n\n';
}

/**
 * Format the note body from a search result.
 */
export function buildNoteBody(result: SearchResult): string {
  return `# ${result.title}\n\n` +
    `${result.snippet}\n\n` +
    `**Source**: [${result.source}](${result.url})\n`;
}

/**
 * Save a search result as a Markdown note in the knowledge base.
 *
 * @param result - The search result to save
 * @param query - The original search query string
 * @param kbRoot - Root path of the knowledge base
 * @returns SaveResult indicating success, path, and whether a conflict was detected
 */
export async function save(result: SearchResult, query: string, kbRoot: string): Promise<SaveResult> {
  const slug = slugify(result.title || query);
  const fileName = `${slug}.md`;
  const researchDir = path.join(kbRoot, RESEARCH_DIR);
  const filePath = path.join(researchDir, fileName);

  // Ensure research/ subdirectory exists
  await fs.mkdir(researchDir, { recursive: true });

  // Dedup: check existing notes for same URL
  const conflict = await checkDuplicateUrl(result.url, researchDir);
  if (conflict) {
    return { success: false, path: filePath, conflict: true, existingPath: conflict };
  }

  // Build and write the note
  const savedAt = new Date().toISOString();
  const frontmatter = buildFrontmatter(result, query, savedAt);
  const body = buildNoteBody(result);
  await fs.writeFile(filePath, frontmatter + body, 'utf-8');

  return { success: true, path: filePath };
}

/**
 * Check existing markdown notes in researchDir for a matching URL.
 * Returns the path of the conflicting file, or null if no conflict.
 */
async function checkDuplicateUrl(url: string, researchDir: string): Promise<string | null> {
  let entries: string[];
  try {
    entries = await fs.readdir(researchDir);
  } catch {
    // Directory doesn't exist yet — no conflicts
    return null;
  }

  for (const entry of entries) {
    if (!entry.endsWith('.md')) {
      continue;
    }
    const filePath = path.join(researchDir, entry);
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const existingUrl = extractField(content, 'url');
      if (existingUrl === url) {
        return filePath;
      }
    } catch {
      // Skip unreadable files
      continue;
    }
  }

  return null;
}

/**
 * Extract a simple string field value from YAML frontmatter without full parsing.
 */
function extractField(content: string, field: string): string | null {
  const regex = new RegExp(`^${field}:\\s*(.+)$`, 'm');
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}
