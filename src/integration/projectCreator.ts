/**
 * ProjectCreator — creates OpenCode projects from knowledge-base notes.
 *
 * Flow:
 *  1. Read the note file and extract frontmatter + body
 *  2. If already linked (opencodeProject in frontmatter) → return existing
 *  3. Create an OpenCode session, send note content as the initial prompt
 *  4. Create a project directory from the note title
 *  5. Update the note's frontmatter with project metadata
 */

import * as fs from 'fs';
import * as path from 'path';
import { OpenCodeClient } from '../opencode/client';
import {
  extractFrontmatter,
  hasFrontmatter,
} from '../engine/frontmatter';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProjectCreatorResult {
  type: 'created' | 'resumed';
  project: {
    notePath: string;
    noteTitle: string;
    sessionId: string;
    projectDir: string;
    createdAt: string;
  };
}

export interface ProjectCreatorOptions {
  /** Base path under which project directories are created. Defaults to kbRoot parent. */
  projectsRoot?: string;
}

// ---------------------------------------------------------------------------
// ProjectCreator
// ---------------------------------------------------------------------------

export class ProjectCreator {
  constructor(
    private opencodeClient: OpenCodeClient,
    private options: ProjectCreatorOptions = {},
  ) {}

  /**
   * Create an OpenCode project from a knowledge-base note.
   *
   * @param notePath  Absolute path to the .md note file
   * @param kbRoot    Absolute path to the knowledge-base root directory
   */
  async createFromNote(
    notePath: string,
    kbRoot: string,
  ): Promise<ProjectCreatorResult> {
    // -- 1. Read note file -------------------------------------------------
    if (!fs.existsSync(notePath)) {
      throw new Error(`Note not found: ${notePath}`);
    }

    const rawContent = fs.readFileSync(notePath, 'utf-8');

    // -- 2. Extract frontmatter -------------------------------------------
    let frontmatter: Record<string, unknown> = {};
    let body = rawContent;

    if (hasFrontmatter(rawContent)) {
      const parsed = extractFrontmatter(rawContent);
      if (parsed) {
        frontmatter = { ...parsed };
        // Strip frontmatter to get body
        const bodyStart = rawContent.search(/\n---\s*\n/);
        if (bodyStart !== -1) {
          body = rawContent.slice(bodyStart + 5); // +5 = skip past \n---\n
        }
      }
    }

    // -- 3. Already linked? ------------------------------------------------
    const existingProjectPath = frontmatter['opencodeProject'];
    if (existingProjectPath && typeof existingProjectPath === 'string') {
      // Reconstruct the project metadata from the frontmatter
      return {
        type: 'resumed',
        project: {
          notePath,
          noteTitle: extractTitle(frontmatter, notePath),
          sessionId: (frontmatter['opencodeSessionId'] as string) ?? '',
          projectDir: existingProjectPath,
          createdAt: (frontmatter['createdAt'] as string) ?? '',
        },
      };
    }

    // -- 4. Determine note title ------------------------------------------
    const noteTitle = extractTitle(frontmatter, notePath);

    // -- 5. Create session & send prompt ----------------------------------
    const session = await this.opencodeClient.createSession(noteTitle);
    if (!session.id) {
      throw new Error('Failed to create OpenCode session — server may be unreachable');
    }

    const promptBody = buildPrompt(noteTitle, body);
    await this.opencodeClient.sendPrompt(session.id, promptBody);

    // -- 6. Generate project directory ------------------------------------
    const projectDir = this.resolveProjectDir(noteTitle, kbRoot);
    fs.mkdirSync(projectDir, { recursive: true });

    const createdAt = new Date().toISOString();

    // -- 7. Update note frontmatter ---------------------------------------
    const updatedContent = updateNoteFrontmatter(rawContent, {
      opencodeProject: projectDir,
      opencodeSessionId: session.id,
      opencodeStatus: 'created',
      createdAt,
    });
    fs.writeFileSync(notePath, updatedContent, 'utf-8');

    // -- 8. Return result -------------------------------------------------
    return {
      type: 'created',
      project: {
        notePath,
        noteTitle,
        sessionId: session.id,
        projectDir,
        createdAt,
      },
    };
  }

  /**
   * Resolve the project directory path from the note title.
   * Creates a slug from the title and places it under the configured projects root,
   * or under a sibling `opencode-projects` directory next to `kbRoot`.
   */
  private resolveProjectDir(noteTitle: string, kbRoot: string): string {
    const base = this.options.projectsRoot ?? path.resolve(kbRoot, '..', 'opencode-projects');
    const slug = titleToSlug(noteTitle);
    return path.join(base, slug);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Extract a human-readable title from frontmatter or the filename.
 */
function extractTitle(
  frontmatter: Record<string, unknown>,
  notePath: string,
): string {
  if (frontmatter['title'] && typeof frontmatter['title'] === 'string') {
    return frontmatter['title'];
  }
  return path.basename(notePath, path.extname(notePath));
}

/**
 * Convert a title into a filesystem-safe slug.
 */
function titleToSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'untitled';
}

/**
 * Build the initial prompt sent to the OpenCode session.
 * Wraps the note body in a contextual instruction so the AI understands
 * this is a knowledge-base note converted into a project.
 */
function buildPrompt(title: string, body: string): string {
  const trimmed = body.trim();
  if (!trimmed) {
    return `# ${title}\n\n(This note is empty — please start working based on the title.)`;
  }
  return `I want to work on this knowledge-base note as an OpenCode project.\n\n---\n# ${title}\n\n${trimmed}\n---\n\nPlease analyze this note and create a plan for implementing or exploring it.`;
}

/**
 * Fields to inject into the frontmatter.
 */
interface FrontmatterUpdates {
  opencodeProject: string;
  opencodeSessionId: string;
  opencodeStatus: string;
  createdAt: string;
}

/**
 * Update (or add) frontmatter fields in a Markdown file.
 * Preserves the existing frontmatter structure and adds new lines
 * for fields that don't already exist.
 */
function updateNoteFrontmatter(
  rawContent: string,
  updates: FrontmatterUpdates,
): string {
  if (!hasFrontmatter(rawContent)) {
    // No existing frontmatter — prepend one
    const fmLines = [
      '---',
      ...Object.entries(updates).map(([k, v]) => `${k}: ${v}`),
      '---',
      '',
    ];
    return fmLines.join('\n') + rawContent;
  }

  // Existing frontmatter — insert/replace lines inside the --- block
  const lines = rawContent.split('\n');

  // Find the closing ---
  let closeIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---' && lines[i].trim() === lines[i]) {
      closeIdx = i;
      break;
    }
  }
  if (closeIdx === -1) return rawContent; // malformed, bail

  // Collect existing keys inside frontmatter (from line 1 to closeIdx)
  const existingKeys = new Set<string>();
  for (let i = 1; i < closeIdx; i++) {
    const match = lines[i].match(/^(\w+)\s*:/);
    if (match) existingKeys.add(match[1]);
  }

  // Build new lines to insert before the closing ---
  const insertLines: string[] = [];
  for (const [key, value] of Object.entries(updates)) {
    if (!existingKeys.has(key)) {
      insertLines.push(`${key}: ${value}`);
    } else {
      // Update existing line
      for (let i = 1; i < closeIdx; i++) {
        if (lines[i].match(new RegExp(`^${key}\\s*:`))) {
          lines[i] = `${key}: ${value}`;
        }
      }
    }
  }

  // If the closing --- line is right after the opening line (no content yet),
  // insert before it. Otherwise before the closing marker.
  if (insertLines.length > 0) {
    lines.splice(closeIdx, 0, ...insertLines);
  }

  return lines.join('\n');
}