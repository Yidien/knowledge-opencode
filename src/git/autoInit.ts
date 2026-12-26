import * as fs from 'fs';
import * as path from 'path';
import simpleGit from 'simple-git';

const GITIGNORE_CONTENT = `.omo/plans/
.omo/evidence/
node_modules/
`;

export interface InitResult {
  /** Absolute path of the initialized git repo */
  path: string;
  /** Whether a new repo was created (false if already a repo) */
  created: boolean;
}

/**
 * Initialize a git repository at the given project path.
 * Creates a .gitignore file if one doesn't exist, stages all files,
 * and makes the initial commit.
 *
 * @param projectPath - Absolute path to the project directory
 * @param kbNoteName  - Name of the knowledge base note used to create the project
 */
export async function initialize(projectPath: string, kbNoteName: string): Promise<InitResult> {
  const git = simpleGit(projectPath);

  // Initialize the git repo
  const initResult = await git.init();
  const created = !initResult.existing;

  // Write .gitignore if it doesn't already exist
  const gitignorePath = path.join(projectPath, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, GITIGNORE_CONTENT, 'utf-8');
  }

  // Stage all files (including .gitignore)
  await git.add('.');

  // Create the initial commit
  await git.commit(`init: project created from knowledge base note ${kbNoteName}`);

  return {
    path: projectPath,
    created,
  };
}
