// Whether the git that repositories are worked with can be used, for the page of Settings its path is set on.
import * as os from 'node:os';
import { GitUnusableError, gitVersionOf, type GitUnusable } from '@apackdev/git';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { tell } from '#generated/events.ts';
import { openGitRepository } from '../app-git-repository.ts';
import { gitPath } from '../git-program.ts';

/** The git that is run, by its path or as `git` on the PATH: which one it is, or why it can't be used */
export type GitInUse = { program: string } & (
  | { version: string }
  /** `install` is what installs one from a terminal, where one command does */
  | { problem: string; install?: string }
);

/** What installs a git that works on a Mac, for each reason one doesn't. Elsewhere it depends on the system */
const ON_A_MAC: Record<GitUnusable['code'], string> = {
  'git-not-found': 'brew install git',
  'developer-tools-missing': 'xcode-select --install',
  'git-too-old': 'brew install git',
};

/** Looks at it now, whatever was found before: it may have been installed since */
export async function checkGit(): Promise<GitInUse> {
  const program = gitPath();
  // An engine asks this once, so one that is used for nothing else. It asks before it runs `/usr/bin/git`, which on a
  // Mac without the developer tools offers to install them
  const engine = openGitRepository(os.tmpdir());
  try {
    await engine.readTrust();
  } catch (error) {
    if (!(error instanceof GitUnusableError)) throw error;
    return { program, problem: error.message, ...(process.platform === 'darwin' && { install: ON_A_MAC[error.unusable.code] }) };
  } finally {
    await engine.close();
  }
  const { stdout } = await execFileWhileWorking(program, ['--version'], { timeout: 10_000 });
  // The repository that is shown may have been opened while there was none
  tell('sourceControl', { type: 'CHECK', byWindow: true });
  return { program, version: gitVersionOf(stdout) ?? stdout.trim() };
}
