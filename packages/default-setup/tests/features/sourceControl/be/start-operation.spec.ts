// A merge, a rebase and a cherry-pick begun from the window: each runs clean and can be undone, or stops on a
// conflict, which the status describes and the window can carry on or give up; and the history the window is
// shown holds another branch's commits, to pick from. The repositories are real ones, driven through source
// control's commands as a window drives them.
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { answered, refused } from '../../../_support/asks.ts';

const dirs: string[] = [];
/** The repository each case is over */
let directory = '';
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const asWindow = { client: 'c-main' };
const git = async (cwd: string, ...args: string[]) =>
  (await execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd })).stdout.trim();

/**
 * Source control over `main`, with `side` branched from their base: each has a commit of its own, which change
 * `m.txt` both (to conflict) or different files (to go clean)
 */
async function sourceControlOverTwoBranches({ conflicting }: { conflicting: boolean }) {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-start-')));
  dirs.push(directory);
  const write = (file: string, content: string) => fs.writeFileSync(path.join(directory, file), content);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  await git(directory, 'config', 'user.name', 'Test');
  await git(directory, 'config', 'user.email', 'test@example.com');
  write('m.txt', 'base\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'base');
  await git(directory, 'checkout', '--quiet', '-b', 'side');
  write(conflicting ? 'm.txt' : 's.txt', 'side\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'side');
  await git(directory, 'checkout', '--quiet', 'main');
  write('m.txt', 'main\n');
  await git(directory, 'commit', '--quiet', '-am', 'main');
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return { head: () => git(directory, 'rev-parse', 'HEAD'), side: await git(directory, 'rev-parse', 'side') };
}

async function operationNow(): Promise<{ kind: string } | undefined> {
  const call = app!.ask('sourceControl', { type: 'readStatus', directory }, asWindow);
  return ((await answered(call)) as { operation?: { kind: string } }).operation;
}

const KINDS = ['merge', 'rebase', 'cherry-pick'] as const;
const targetOf = (kind: (typeof KINDS)[number], side: string) => (kind === 'cherry-pick' ? side : 'side');

describe.each(KINDS)('a %s', (kind) => {
  it('runs clean, brings in what the other branch changed, and can be undone', async () => {
    const { head, side } = await sourceControlOverTwoBranches({ conflicting: false });
    const before = await head();

    const call = app!.ask('sourceControl', { type: 'startOperation', directory, kind, target: targetOf(kind, side) }, asWindow);

    const { undoable, ...started } = await answered(call);
    expect(started).toEqual({ stopped: false });
    expect(fs.readFileSync(path.join(directory, 's.txt'), 'utf8')).toBe('side\n');
    expect(undoable).not.toBeNull();

    const undo = app!.ask('sourceControl', { type: 'undoLast', directory }, asWindow);
    await answered(undo);
    expect(await head(), 'and undoing it puts the branch back').toBe(before);
  });

  it('stops on a conflict, which is in progress until the window gives it up', async () => {
    const { head, side } = await sourceControlOverTwoBranches({ conflicting: true });
    const before = await head();

    const call = app!.ask('sourceControl', { type: 'startOperation', directory, kind, target: targetOf(kind, side) }, asWindow);

    expect(await answered(call)).toEqual({ stopped: true });
    expect(await operationNow()).toMatchObject({ kind });

    const abort = app!.ask('sourceControl', { type: 'moveOperation', directory, move: 'abort' }, asWindow);
    await answered(abort);
    expect(await operationNow()).toBeUndefined();
    expect(await head()).toBe(before);
    expect(fs.readFileSync(path.join(directory, 'm.txt'), 'utf8')).toBe('main\n');
  });
});

it('begins none while another is in progress, and says which', async () => {
  await sourceControlOverTwoBranches({ conflicting: true });
  const first = app!.ask('sourceControl', { type: 'startOperation', directory, kind: 'merge', target: 'side' }, asWindow);
  await answered(first);

  const second = app!.ask('sourceControl', { type: 'startOperation', directory, kind: 'rebase', target: 'side' }, asWindow);

  expect(((await refused(second)) as { message: string }).message).toMatch(/merge of side is in progress/);
});

it('says what a merge would do before it is done', async () => {
  await sourceControlOverTwoBranches({ conflicting: true });

  const call = app!.ask('sourceControl', { type: 'previewMerge', directory, target: 'side' }, asWindow);

  expect(await answered(call)).toEqual({ kind: 'conflicts', files: ['m.txt'] });
});

it('shows the window the commits of every local branch, to pick from', async () => {
  const { side } = await sourceControlOverTwoBranches({ conflicting: false });
  // A remote's branch is not among them: a commit only it holds is not shown
  await git(directory, 'checkout', '--quiet', '-b', 'elsewhere', 'main~1');
  fs.writeFileSync(path.join(directory, 'e.txt'), 'e\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'elsewhere');
  await git(directory, 'update-ref', 'refs/remotes/origin/elsewhere', 'HEAD');
  await git(directory, 'checkout', '--quiet', 'main');
  await git(directory, 'branch', '--quiet', '-D', 'elsewhere');

  const call = app!.ask('sourceControl', { type: 'readHistory', directory }, asWindow);
  const { commits } = (await answered(call)) as { commits: { hash: string; subject: string }[] };

  expect(commits.map((commit) => commit.subject).sort()).toEqual(['base', 'main', 'side']);
  expect(commits.map((commit) => commit.hash)).toContain(side);
});
