// No two worktrees are on one branch. A branch is one ref, so a commit or a reset in either moves the other's HEAD and
// leaves its files where they were: whatever differs then reads there as staged, by nobody. Git refuses `git checkout
// <branch>` for a branch that another worktree is on, and does not refuse `git checkout -B <branch>`.
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';

/** Each branch that more than one worktree is on, with those worktrees, from `git worktree list --porcelain` */
function sharedBranches(listing: string): string[] {
  const worktrees = [...listing.matchAll(/^worktree (.+)\n(?:.+\n)*?branch (.+)$/gm)];
  return [...Map.groupBy(worktrees, ([, , branch]) => branch!)]
    .filter(([, on]) => on.length > 1)
    .map(([branch, on]) => `${branch}: ${on.map(([, worktree]) => worktree).join(', ')}`);
}

it('has every worktree of this repository on a branch of its own, or on none', async () => {
  const { stdout } = await execFileWhileWorking('git', ['worktree', 'list', '--porcelain'], { cwd: REPO_ROOT });
  expect(stdout).toContain('worktree ');
  expect(sharedBranches(stdout), 'in all but one: git checkout --detach, or a branch of its own').toEqual([]);
});

it('names a branch with every worktree on it, and leaves out those that are detached', () => {
  const at = (worktree: string, on: string) => `worktree ${worktree}\nHEAD 243e106479\n${on}\n\n`;
  const listing = [
    at('/repo', 'branch refs/heads/master'),
    at('/detached', 'detached'),
    at('/a', 'branch refs/heads/one'),
    at('/also detached', 'detached'),
    at('/b c', 'branch refs/heads/master'),
  ].join('');
  expect(sharedBranches(listing)).toEqual(['refs/heads/master: /repo, /b c']);
});
