// Amending the last commit and rewording, folding or dropping one in the history, asked for by the window: each
// leaves the tree's content as it was (a drop aside, which takes out what its commit brought) and can be undone,
// and one a remote branch already holds is done only once the window says to go on. The repositories are real
// ones, driven through source control's commands as a window drives them.
import { afterEach, expect, it, onTestFinished } from 'vitest';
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

/** Source control over four commits, each adding a file named for it, the third with a body to its message */
async function sourceControlOverFourCommits() {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-rewrite-')));
  dirs.push(directory);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  await git(directory, 'config', 'user.name', 'Test');
  await git(directory, 'config', 'user.email', 'test@example.com');
  for (const name of ['one', 'two', 'three', 'four']) {
    fs.writeFileSync(path.join(directory, `${name}.txt`), `${name}\n`);
    await git(directory, 'add', '.');
    await git(directory, 'commit', '--quiet', '-m', name, ...(name === 'three' ? ['-m', 'Why three.'] : []));
  }
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return {
    head: () => git(directory, 'rev-parse', 'HEAD'),
    commit: (subject: string) => git(directory, 'log', '--format=%H', `--grep=^${subject}$`, 'HEAD'),
    subjects: async () => (await git(directory, 'log', '--format=%s')).split('\n'),
    files: async () => (await git(directory, 'ls-tree', '--name-only', 'HEAD')).split('\n'),
  };
}

async function undo() {
  const call = app!.ask('sourceControl', 'undoLast', { directory }, asWindow);
  await answered(call);
}

it('amends the last commit with what is staged and a new message, and undoing it puts it back', async () => {
  const { head, subjects, files } = await sourceControlOverFourCommits();
  const before = await head();
  fs.writeFileSync(path.join(directory, 'late.txt'), 'late\n');
  await git(directory, 'add', 'late.txt');

  const call = app!.ask('sourceControl', 'amend', { directory, message: 'four, amended' }, asWindow);
  await answered(call);

  expect((await subjects())[0]).toBe('four, amended');
  expect(await files()).toContain('late.txt');
  await undo();
  expect(await head()).toBe(before);
});

it('rewords a commit with its whole message, keeping those after it and the tree as it was', async () => {
  const { head, commit, subjects } = await sourceControlOverFourCommits();
  const before = await head();
  const tree = await git(directory, 'rev-parse', 'HEAD^{tree}');
  const three = await commit('three');

  const read = app!.ask('sourceControl', 'readCommitMessage', { directory, hash: three }, asWindow);
  const message = (await answered(read)) as string;
  expect(message).toBe('three\n\nWhy three.');

  const call = app!.ask(
    'sourceControl',
    'rewriteCommit',
    { directory, hash: three, action: 'reword', message: message.replace('three', 'three, reworded') },
    asWindow,
  );
  expect((await answered(call)).undoable, 'and it can be taken back').toMatchObject({ summary: expect.any(String) });

  expect(await subjects()).toEqual(['four', 'three, reworded', 'two', 'one']);
  expect(await git(directory, 'log', '-1', '--format=%b', 'HEAD~1'), 'and its body is kept').toBe('Why three.');
  expect(await git(directory, 'rev-parse', 'HEAD^{tree}')).toBe(tree);
  await undo();
  expect(await head()).toBe(before);
});

it("folds a commit into the one before it, keeping that one's message and the tree", async () => {
  const { head, commit, subjects } = await sourceControlOverFourCommits();
  const before = await head();
  const tree = await git(directory, 'rev-parse', 'HEAD^{tree}');

  const call = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: await commit('three'), action: 'squash' }, asWindow);
  await answered(call);

  expect(await subjects()).toEqual(['four', 'two', 'one']);
  expect(await git(directory, 'rev-parse', 'HEAD^{tree}')).toBe(tree);
  await undo();
  expect(await head()).toBe(before);
});

it('rewrites in the app, whose program is Electron, and tells the hooks that git runs nothing of it', async () => {
  const { commit, subjects } = await sourceControlOverFourCommits();
  const elsewhere = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-rewrite-electron-')));
  dirs.push(elsewhere);
  // It runs a script only where it is told to be Node, as Electron's own does
  const electron = path.join(elsewhere, 'Electron Helper');
  const node = process.execPath;
  const program = `#!/bin/sh\n[ "$ELECTRON_RUN_AS_NODE" = 1 ] || { echo 'This is a helper executable' >&2; exit 1; }\nexec '${node}' "$@"\n`;
  fs.writeFileSync(electron, program, { mode: 0o755 });
  process.execPath = electron;
  onTestFinished(() => void (process.execPath = node));
  const told = path.join(elsewhere, 'told');
  const hook = `#!/bin/sh\necho "node=\${ELECTRON_RUN_AS_NODE:-no}" > '${told}'\n`;
  fs.writeFileSync(path.join(directory, '.git', 'hooks', 'post-rewrite'), hook, { mode: 0o755 });
  await answered(app!.ask('sourceControl', 'trustRepository', { directory, repository: path.join(directory, '.git') }, asWindow));

  const call = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: await commit('two'), action: 'drop' }, asWindow);
  await answered(call);

  expect(await subjects()).toEqual(['four', 'three', 'one']);
  expect(fs.readFileSync(told, 'utf8')).toBe('node=no\n');
});

it('drops a commit, taking out only what it brought', async () => {
  const { head, commit, subjects, files } = await sourceControlOverFourCommits();
  const before = await head();

  const call = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: await commit('two'), action: 'drop' }, asWindow);
  await answered(call);

  expect(await subjects()).toEqual(['four', 'three', 'one']);
  expect(await files()).toEqual(['four.txt', 'one.txt', 'three.txt']);
  await undo();
  expect(await head()).toBe(before);
});

it('asks before rewriting a commit a remote branch holds, and rewrites it once the window says to', async () => {
  const { commit, subjects } = await sourceControlOverFourCommits();
  await git(directory, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const three = await commit('three');

  const unconfirmed = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: three, action: 'drop' }, asWindow);
  expect(await refused(unconfirmed), 'the window is asked whether to go on').toMatchObject({
    kind: 'published',
    message: expect.stringMatching(/already on a remote branch/),
  });
  expect(await subjects(), 'and nothing was rewritten').toEqual(['four', 'three', 'two', 'one']);

  const call = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: three, action: 'drop', evenIfPublished: true }, asWindow);
  await answered(call);
  expect(await subjects()).toEqual(['four', 'two', 'one']);
});

it('refuses a fold of the first commit, and a commit across a merge', async () => {
  const { commit } = await sourceControlOverFourCommits();

  const first = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: await commit('one'), action: 'squash' }, asWindow);
  expect(((await refused(first)) as { message: string }).message).toMatch(/nothing before it/);

  await git(directory, 'checkout', '--quiet', '-b', 'side', 'HEAD~1');
  fs.writeFileSync(path.join(directory, 'side.txt'), 'side\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'side');
  await git(directory, 'checkout', '--quiet', 'main');
  await git(directory, 'merge', '--quiet', '--no-ff', '-m', 'merged', 'side');
  const acrossMerge = app!.ask('sourceControl', 'rewriteCommit', { directory, hash: await commit('two'), action: 'drop' }, asWindow);
  expect(((await refused(acrossMerge)) as { message: string }).message).toMatch(/merge is among/);
});
