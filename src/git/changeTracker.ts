import simpleGit from 'simple-git';

export interface ChangeFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface CommitChange {
  hash: string;
  message: string;
  author: string;
  date: string;
  files: ChangeFile[];
}

function parseDiffStatLine(line: string): ChangeFile | null {
  // Handles lines like: " src/file.ts | 5 ++--" or " src/file.ts | 3 +"
  // The <path> | <changes> <additions><deletions> format
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(' ') || trimmed.includes('(mode change')) {
    return null;
  }

  // Match: filename | changes (+/- indicators optional)
  const match = trimmed.match(/^(.+?)\s+\|\s+(\d+)\s*(.*?)$/);
  if (!match) {
    return null;
  }

  const path = match[1].trim();
  const changes = parseInt(match[2], 10);
  const indicators = match[3] || '';

  const additions = (indicators.match(/\+/g) || []).length;
  const deletions = (indicators.match(/-/g) || []).length;

  // If no +/- indicators, use the raw number (binary or no change detail)
  if (additions === 0 && deletions === 0) {
    return { path, additions: 0, deletions: 0 };
  }

  return { path, additions, deletions };
}

/**
 * Get recent commits from the git log.
 *
 * @param projectPath - Absolute path to the git repository
 * @param count       - Number of recent commits to fetch (default: 10)
 */
export async function getRecentChanges(
  projectPath: string,
  count: number = 10,
): Promise<CommitChange[]> {
  const git = simpleGit(projectPath);
  const logResult = await git.log({ maxCount: count });

  return logResult.all.map((entry) => ({
    hash: entry.hash,
    message: entry.message,
    author: entry.author_name,
    date: entry.date,
    files: [],
  }));
}

/**
 * Get detailed diff statistics for a specific commit.
 *
 * @param projectPath - Absolute path to the git repository
 * @param hash        - Full or short commit hash
 */
export async function getDiff(
  projectPath: string,
  hash: string,
): Promise<CommitChange | null> {
  const git = simpleGit(projectPath);

  // Get commit details via log
  const logResult = await git.log({
    maxCount: 1,
    from: hash,
    to: hash,
  });

  if (logResult.all.length === 0) {
    return null;
  }

  const commitEntry = logResult.all[0];

  // Get diff stat for the commit - compare with parent
  // For initial commit (no parent), use --root
  let diffResult;
  try {
    diffResult = await git.diffSummary([`${hash}^..${hash}`]);
  } catch {
    // If parent doesn't exist (initial commit), use --root
    diffResult = await git.diffSummary([`--root`, hash]);
  }

  const files: ChangeFile[] = diffResult.files.map((file) => ({
    path: file.file,
    additions: 'insertions' in file ? (file as any).insertions : 0,
    deletions: 'deletions' in file ? (file as any).deletions : 0,
  }));

  return {
    hash: commitEntry.hash,
    message: commitEntry.message,
    author: commitEntry.author_name,
    date: commitEntry.date,
    files,
  };
}