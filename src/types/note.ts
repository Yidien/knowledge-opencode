/**
 * WikiLink: a parsed [[link]] found in a note.
 */
export interface WikiLink {
  source: string;
  target: string;
  alias?: string;
  displayText: string;
  lineNumber: number;
}

/**
 * Note: a knowledge-base markdown note.
 */
export interface Note {
  id: string;
  path: string;
  title: string;
  tags: string[];
  frontmatter: Record<string, any>;
  wikiLinks: WikiLink[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Creates a Note from minimal required input.
 * Auto-generates id (path-based), wikiLinks (empty), createdAt, and updatedAt.
 */
export function createNote(data: {
  path: string;
  title: string;
  tags?: string[];
  frontmatter?: Record<string, any>;
}): Note {
  const now = new Date().toISOString();
  return {
    id: data.path,
    path: data.path,
    title: data.title,
    tags: data.tags ?? [],
    frontmatter: data.frontmatter ?? {},
    wikiLinks: [],
    createdAt: now,
    updatedAt: now,
  };
}