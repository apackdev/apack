// Which checkout a folder is in, as its files say it, held against what git itself says of the same folder: trust is given to
// a repository by that name, whichever of the two found it. And whose it is where only the folder says so.
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { checkoutOf, type Checkout } from '#features/sourceControl/be/checkout.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';

/** Each repository beside the others, for a case to look at one of their folders */
let home = '';
const at = (...names: string[]) => path.join(home, ...names);

const git = (cwd: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'protocol.file.allow=always', ...args], {
    cwd,
  });

/** A repository with one commit, and a folder in it */
async function repository(name: string, ...how: string[]): Promise<void> {
  fs.mkdirSync(at(name, 'src'), { recursive: true });
  await git(at(name), 'init', '--quiet', '--initial-branch=main', ...how);
  fs.writeFileSync(at(name, 'src', 'a.txt'), 'words\n');
  await git(at(name), 'add', '.');
  await git(at(name), 'commit', '--quiet', '-m', 'first');
}

beforeAll(async () => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'checkouts-')));
  await repository('plain');
  fs.mkdirSync(at('plain', 'hollow', '.git'), { recursive: true });
  fs.symlinkSync(at('plain', 'src'), at('link'), 'junction');
  await git(at('plain'), 'worktree', 'add', '--quiet', at('worktree'));

  await repository('apart', '--separate-git-dir', at('state'));
  await git(home, 'clone', '--quiet', '--bare', at('plain'), at('bare.git'));
  await git(at('bare.git'), 'worktree', 'add', '--quiet', at('of-bare'));

  await repository('outer');
  await git(at('outer'), 'submodule', '--quiet', 'add', at('plain'), 'inner');
  fs.mkdirSync(at('none'));

  // Folders of a stranger's that say they are checkouts of `plain`, each in another way
  for (const name of ['says-its', 'says-shared', 'says-a-worktree', 'links']) fs.mkdirSync(at(name));
  fs.writeFileSync(at('says-its', '.git'), `gitdir: ${at('plain', '.git')}\n`);
  fs.mkdirSync(at('says-shared', '.git'));
  for (const [file, text] of Object.entries({
    HEAD: 'ref: refs/heads/main',
    commondir: at('plain', '.git'),
    gitdir: at('says-shared', '.git'),
  })) {
    fs.writeFileSync(at('says-shared', '.git', file), `${text}\n`);
  }
  fs.writeFileSync(at('says-a-worktree', '.git'), `gitdir: ${at('plain', '.git', 'worktrees', 'worktree')}\n`);
  fs.symlinkSync(at('plain', '.git'), at('links', '.git'), 'junction');
});
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

it.each<[of: string, folder: string, found: () => Checkout | undefined]>([
  ['a repository', 'plain', () => ({ root: at('plain'), repository: at('plain', '.git') })],
  ['a folder in one', 'plain/src', () => ({ root: at('plain'), repository: at('plain', '.git') })],
  ['a link to that', 'link', () => ({ root: at('plain'), repository: at('plain', '.git') })],
  ['a folder in one whose `.git` holds nothing', 'plain/hollow', () => ({ root: at('plain'), repository: at('plain', '.git') })],
  [
    'a linked worktree, which shares the state of its repository',
    'worktree/src',
    () => ({ root: at('worktree'), repository: at('plain', '.git'), main: at('plain') }),
  ],
  ['a linked worktree of a repository that is checked out nowhere', 'of-bare', () => ({ root: at('of-bare'), repository: at('bare.git') })],
  [
    'a submodule, which is a repository of its own',
    'outer/inner/src',
    () => ({ root: at('outer', 'inner'), repository: at('outer', '.git', 'modules', 'inner') }),
  ],
  ['a folder in none', 'none', () => undefined],
])('finds %s where git does', async (_, folder, found) => {
  const directory = at(...folder.split('/'));

  expect(await checkoutOf(directory)).toEqual(found());
  // The engine takes the path it is given for where that is, so it is given the real one
  const named = await withRepository(fs.realpathSync(directory), async (engine) => (await engine.readTrust()).repository);
  expect(named).toBe(found()?.repository);
});

// A search that began anew at each of them would take days
it('is through a file of a stranger at once, which has a million signs in the place of a path', async () => {
  const many = 1_000_000;
  fs.mkdirSync(at('wide'));
  fs.writeFileSync(at('wide', '.git'), `gitdir: a${' '.repeat(many)}b`);
  expect(await checkoutOf(at('wide'))).toBeUndefined();

  fs.mkdirSync(at('tall', 'hidden'), { recursive: true });
  for (const [name, text] of Object.entries({
    '.git': 'gitdir: hidden',
    'hidden/HEAD': 'ref: refs/heads/main',
    'hidden/config': `x${'\n'.repeat(many)}y`,
  })) {
    fs.writeFileSync(at('tall', name), text);
  }
  expect(await checkoutOf(at('tall'))).toEqual({ root: at('tall'), repository: at('tall') });
});

it.each(['says-its', 'says-shared', 'says-a-worktree', 'links', 'apart'])(
  'takes a folder for itself that a repository knows nothing of, whichever way it names one: %s',
  async (name) => {
    expect(await checkoutOf(at(name))).toEqual({ root: at(name), repository: at(name) });
  },
);
