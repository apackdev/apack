// The git that repositories are worked with.
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { settingsOf } from '#generated/settings.ts';
import { findProgram, type Program } from '#features/code/be/utils/find-program.ts';

const git: Program = {
  command: 'git',
  places: {
    // Where Git for Windows installs, for each kind of Program Files, then for the user alone
    win32: [
      '%ProgramW6432%/Git/cmd/git.exe',
      '%ProgramFiles(x86)%/Git/cmd/git.exe',
      '%ProgramFiles%/Git/cmd/git.exe',
      '%LOCALAPPDATA%/Programs/Git/cmd/git.exe',
    ],
    // An installed git ahead of the system's: on macOS `/usr/bin/git` stands for the developer tools until they are
    // installed, which the engine asks before it runs it, and only by that path
    unix: ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git'],
  },
};

/** The path of it. Whether it can be used is the engine's to ask, before its first command: nothing is run to find it */
export const gitPath = (): string => findProgram(git, settingsOf('code').get().cliPaths.git);

/** Runs it, and says where it is or why it can't be run */
export async function testGit(): Promise<{ success: true; resolvedPath: string } | { success: false; error: string }> {
  const resolvedPath = gitPath();
  try {
    await execFileWhileWorking(resolvedPath, ['--version'], { timeout: 10_000 });
    return { success: true, resolvedPath };
  } catch (error) {
    return { success: false, error: errorMessage(error) || 'Command failed' };
  }
}
