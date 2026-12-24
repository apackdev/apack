// A pull request's changes as the panel compares them, over a real bare remote serving the pull request's ref as
// GitHub does, asked as a window asks: a file's original side is where the branch
// left its base, so what the base did since is not shown as undone; a base the checkout has only on the remote is
// compared with; the remote the branch follows is the one fetched from, whatever it is called; and opening a file
// fetches nothing, the comparison having fetched once.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';

const asWindow = { client: 'c-main' };
const dirs: string[] = [];
/** The checkout each case asks about */
let directory = '';
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const git = async (cwd: string, ...args: string[]) =>
  (await execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd })).stdout.trim();

const commit = async (cwd: string, file: string, content: string, message: string) => {
  fs.writeFileSync(path.join(cwd, file), content);
  await git(cwd, 'add', '.');
  await git(cwd, 'commit', '--quiet', '-m', message);
};

/**
 * A remote whose `main` has `a.txt`, and pull request #1 from `feature`, which changes it; `main` then moves on and
 * changes it too. The checkout is cloned after, its remote called `remote`, `prepare` shapes it, and it is the folder
 * the Code surface shows
 */
async function pullRequestOver({
  remote: remoteName = 'origin',
  prepare,
}: { remote?: string; prepare?: (checkout: string) => Promise<unknown> } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-comparison-')));
  dirs.push(root);
  const remote = path.join(root, 'remote.git');
  const author = path.join(root, 'author');
  const checkout = path.join(root, 'checkout');
  await execFileWhileWorking('git', ['init', '--quiet', '--bare', '--initial-branch=main', remote]);
  await execFileWhileWorking('git', ['init', '--quiet', '--initial-branch=main', author]);
  await commit(author, 'a.txt', 'one\n', 'first');
  await git(author, 'remote', 'add', 'origin', remote);
  await git(author, 'checkout', '--quiet', '-b', 'feature');
  await commit(author, 'a.txt', 'one\nfeature\n', 'the feature');
  await git(author, 'checkout', '--quiet', 'main');
  await commit(author, 'a.txt', 'zero\none\n', 'the base moves on');
  await git(author, 'push', '--quiet', 'origin', 'main', 'feature', 'feature:refs/pull/1/head');
  await execFileWhileWorking('git', ['clone', '--quiet', '-o', remoteName, remote, checkout]);
  await prepare?.(checkout);
  directory = checkout;
  app = await startApp({ systems: ['pullRequests', 'sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return { running: app, remote, root };
}

/** What a window's ask about the checkout is answered, which has to be answered rather than refused */
const answered = async (running: NonNullable<typeof app>, name: string, args?: object): Promise<Record<string, any>> => {
  const outcome = await running.ask('pullRequests', name, { ...args, directory }, asWindow);
  if (!outcome.ok) throw new Error(`${name} was refused: ${outcome.failure.message}`);
  return outcome.value as Record<string, any>;
};

/** Why a window's ask about the checkout was refused, which has to be refused */
const refused = async (running: NonNullable<typeof app>, name: string, args?: object) => {
  const outcome = await running.ask('pullRequests', name, { ...args, directory }, asWindow);
  if (outcome.ok) throw new Error(`${name} was answered, not refused`);
  return outcome.failure;
};

const pr = { baseBranch: 'main', headBranch: 'feature', prNumber: 1 };

it("reads a file's original side where the branch left its base, so what the base did since is not shown as undone", async () => {
  const { running } = await pullRequestOver();

  expect(await answered(running, 'readBranchDiff', pr)).toEqual([expect.objectContaining({ path: 'a.txt' })]);
  expect(await answered(running, 'readFileDiff', { path: 'a.txt', ...pr })).toMatchObject({
    originalContent: 'one\n',
    modifiedContent: 'one\nfeature\n',
  });
});

it("reads a renamed file's original side where the file was", async () => {
  const { running, root } = await pullRequestOver();
  const author = path.join(root, 'author');
  await git(author, 'checkout', '--quiet', 'feature');
  await git(author, 'mv', 'a.txt', 'b.txt');
  await commit(author, 'b.txt', 'one\nb\n', 'renamed');
  await git(author, 'push', '--quiet', 'origin', 'feature', 'feature:refs/pull/1/head');

  const [renamed] = (await answered(running, 'readBranchDiff', pr)) as { path: string; originalPath?: string }[];
  expect(renamed).toMatchObject({ path: 'b.txt', originalPath: 'a.txt', status: 'renamed' });
  expect(await answered(running, 'readFileDiff', { path: 'b.txt', originalPath: renamed!.originalPath, ...pr })).toMatchObject({
    path: 'b.txt',
    originalContent: 'one\n',
    modifiedContent: 'one\nb\n',
  });
});

it('compares with a base the checkout has only on the remote', async () => {
  const { running } = await pullRequestOver({
    prepare: async (checkout) => {
      await git(checkout, 'checkout', '--quiet', '-b', 'work');
      await git(checkout, 'branch', '--quiet', '-D', 'main');
    },
  });

  expect(await answered(running, 'readBranchDiff', pr)).toEqual([expect.objectContaining({ path: 'a.txt' })]);
  expect(await answered(running, 'readFileDiff', { path: 'a.txt', ...pr })).toMatchObject({ originalContent: 'one\n' });
  // The checkout's own branch against the remote's base, which is all there is of it here
  expect(await answered(running, 'readBranchDiff', { baseBranch: 'main' })).toEqual([]);
  expect(await refused(running, 'readBranchDiff', { baseBranch: 'gone', headBranch: 'feature' })).toMatchObject({
    message: 'gone, the branch this is compared with, is not on the remote.',
  });
});

it('fetches from the remote the branch follows, whatever it is called', async () => {
  const { running } = await pullRequestOver({ remote: 'upstream' });

  expect(await answered(running, 'readBranchDiff', pr)).toEqual([expect.objectContaining({ path: 'a.txt' })]);
  expect(await answered(running, 'readBranchDiff', { baseBranch: 'main', headBranch: 'feature' })).toHaveLength(1);
});

it('opens a file of a comparison without fetching again, and says a fetch that failed', async () => {
  const { running, remote, root } = await pullRequestOver();
  await answered(running, 'readBranchDiff', pr);
  // The remote cannot be reached any more: only a fetch would notice
  fs.renameSync(remote, path.join(root, 'moved.git'));

  expect(await answered(running, 'readFileDiff', { path: 'a.txt', ...pr })).toMatchObject({
    modifiedContent: 'one\nfeature\n',
  });
  expect(await refused(running, 'readBranchDiff', { baseBranch: 'main', headBranch: 'feature' })).toMatchObject({
    message: expect.stringContaining('feature could not be fetched from origin'),
  });
});

it('says a comparison both of whose sides are gone, with nothing left unhandled', async () => {
  const { running } = await pullRequestOver();

  expect(await refused(running, 'readBranchDiff', { baseBranch: 'gone too', headBranch: 'gone' })).toMatchObject({
    message: 'gone is no longer on the remote, so its changes cannot be compared.',
  });
});
