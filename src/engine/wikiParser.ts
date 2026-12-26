export interface WikiLink {
  /** Source file path */
  source: string;
  /** Target note name (after [[, before | or # or ]]) */
  target: string;
  /** Display alias after | (undefined if no alias) */
  alias?: string;
  /** Text to display (alias || target) */
  displayText: string;
  /** 1-based line number in source file */
  lineNumber: number;
}

// Matches [[target]], [[target|alias]], [[target#heading]]
// Groups: $1 = target note name, $2 = alias (optional), $3 = heading/anchor (optional)
const WIKI_LINK_REGEX = /\[\[([^\]|#]+)(?:\|([^\]|#]*))?(?:#([^\]]*))?\]\]/g;

/**
 * Parse Obsidian-style wiki links from Markdown content.
 *
 * Handles:
 * - [[target]] — basic link
 * - [[target|alias]] — link with display alias
 * - [[target#heading]] — link with heading anchor
 * - [[target|alias#heading]] — link with alias and heading
 * - Escaped brackets \\[[not a link]] — skipped
 * - Multiple links on the same line
 */
export function parseWikiLinks(content: string, sourceFile: string): WikiLink[] {
  if (!content) {
    return [];
  }

  const links: WikiLink[] = [];
  const lines = content.split('\n');

  // Reset lastIndex for fresh parsing
  WIKI_LINK_REGEX.lastIndex = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineNumber = lineIdx + 1; // 1-based

    // Check for escaped brackets \\[[ — skip entire line if it starts with escaped
    // Handles: text \\[[not a link]] more text
    const escapedRegex = /\\\\\[\[/g;
    let match: RegExpExecArray | null;

    // Reset the regex for this line
    WIKI_LINK_REGEX.lastIndex = 0;

    while ((match = WIKI_LINK_REGEX.exec(line)) !== null) {
      const fullMatch = match[0];
      const matchIndex = match.index;

      // Check if this match is preceded by an escape backslash
      // We need to count consecutive backslashes before [[
      const precedingText = line.slice(0, matchIndex);
      const backslashMatches = precedingText.match(/\\+$/);
      const backslashCount = backslashMatches ? backslashMatches[0].length : 0;

      // If odd number of backslashes, it's escaped — skip
      // Even number (including 0) means it's a real wiki link
      if (backslashCount % 2 === 1) {
        continue;
      }

      const target = match[1]?.trim();
      if (!target) {
        continue;
      }

      // Skip if target contains nested [[ (not a valid wiki link)
      if (target.includes('[[')) {
        continue;
      }

      const alias = match[2] ? match[2].trim() : undefined;
      // heading from match[3] is available if needed in future
      // We only capture target and alias for now per spec

      const link: WikiLink = {
        source: sourceFile,
        target,
        alias: alias || undefined,
        displayText: alias || target,
        lineNumber,
      };

      links.push(link);
    }
  }

  return links;
}
