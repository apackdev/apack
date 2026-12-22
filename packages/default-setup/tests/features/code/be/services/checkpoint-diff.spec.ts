// The patch between two copies of a working tree: what an agent's turn changed, whatever was edited before it and
// whatever is done after it. Every case runs a real git over a real repository.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { cliService } from '#features/code/be/services/cli.ts';
import { trustRepository } from '#features/code/be/services/app-git-repository.ts';

let directory: string;
const file = (name: string) => path.join(directory, name);
const write = (name: string, content: string | Buffer) => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), content);
};
const git = (...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: directory });

beforeEach(async () => {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-checkpoint-diff-')));
  await git('init', '--quiet', '--initial-branch=main');
  write('a.txt', 'one\ntwo\n');
  write('b.txt', 'one\n');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'first');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

/** Copies the tree, does `work`, copies the files it changed, and answers the patch between the two copies */
async function patchOf(work: () => void, after: () => void = () => {}): Promise<string> {
  const from = await cliService.git.checkpoint({ cwd: directory });
  work();
  const paths = (await cliService.git.changedSince(from.id, { cwd: directory })).map((change) => change.path);
  const to = await cliService.git.checkpoint({ cwd: directory, paths });
  after();
  return cliService.git.diffBetween(from.id, to.id, { cwd: directory, paths });
}

/** A patch as the lines that say what changed: each file's header, whether it was made or deleted, and its lines */
const said = (patch: string) => patch.split('\n').filter((line) => !/^(index |--- |\+\+\+ |@@ |$)/.test(line));

it('holds a file that was made and one that was deleted, each whole', async () => {
  expect(
    said(
      await patchOf(() => {
        write('made.txt', 'new\n');
        fs.rmSync(file('b.txt'));
      }),
    ),
  ).toEqual([
    'diff --git a/b.txt b/b.txt',
    'deleted file mode 100644',
    '-one',
    'diff --git a/made.txt b/made.txt',
    'new file mode 100644',
    '+new',
  ]);
});

it('leaves out what a file already held that was never committed, and what was done to it since', async () => {
  write('a.txt', 'one\ntwo\nmine, before\n');
  write('untracked.txt', 'mine\n');

  expect(
    said(
      await patchOf(
        () => {
          write('a.txt', "one\ntwo\nmine, before\nthe turn's\n");
          write('untracked.txt', "mine\nthe turn's\n");
        },
        () => {
          write('a.txt', 'one\nafter\n');
          fs.rmSync(file('untracked.txt'));
        },
      ),
    ),
  ).toEqual([
    'diff --git a/a.txt b/a.txt',
    ' one',
    ' two',
    ' mine, before',
    "+the turn's",
    'diff --git a/untracked.txt b/untracked.txt',
    ' mine',
    "+the turn's",
  ]);
});

it('says a binary file differs, and nothing of what is in it', async () => {
  write('logo.bin', Buffer.from([0, 1, 2]));

  expect(said(await patchOf(() => write('logo.bin', Buffer.from([0, 3, 4]))))).toEqual([
    'diff --git a/logo.bin b/logo.bin',
    'Binary files a/logo.bin and b/logo.bin differ',
  ]);
});

it('reads a path as that path, whether it begins with a dash or holds what a pattern or a pathspec would', async () => {
  // Windows takes no `*` or `:` in a file's name
  const names = ['--output=stolen', '[ab].txt', 'é.txt', ...(process.platform === 'win32' ? [] : ['*.txt', ':(glob)x'])];
  const from = await cliService.git.checkpoint({ cwd: directory });
  for (const name of [...names, 'a.txt']) write(name, 'the turn wrote this\n');
  const to = await cliService.git.checkpoint({ cwd: directory });

  // `a.txt` changed too, and is what two of these would match as patterns
  const patch = await cliService.git.diffBetween(from.id, to.id, { cwd: directory, paths: names });

  expect(
    said(patch)
      .filter((line) => line.startsWith('diff --git'))
      .sort(),
  ).toEqual(names.map((name) => `diff --git a/${name} b/${name}`).sort());
  expect(fs.readdirSync(directory)).not.toContain('stolen');
});

it('answers every file a turn changed, however many there are', async () => {
  const names = Array.from({ length: 450 }, (_, n) => `many/${n}.txt`);

  const patch = await patchOf(() => {
    for (const name of names) write(name, 'made\n');
  });

  expect(said(patch).filter((line) => line.startsWith('diff --git'))).toHaveLength(names.length);
});

// Fires for a patch read with `git diff`, or in the repository, without the switches that turn these off
it.each(['local', 'global'])('runs nothing the %s configuration names for a diff, and prints what it would without it', async (scope) => {
  vi.stubEnv('GIT_CONFIG_GLOBAL', file('.git/global-config'));
  const ran = file('.git/ran');
  const program = file('.git/program.sh');
  fs.writeFileSync(program, `#!/bin/sh\necho ran >> '${ran}'\necho converted\n`, { mode: 0o755 });
  const attributes = '*.txt diff=named\nb.txt -diff\n';
  write('.gitattributes', attributes);
  fs.writeFileSync(file('.git/global-attributes'), attributes);
  trustRepository(file('.git'));
  for (const [key, value] of [
    ['diff.external', program],
    ['diff.named.command', program],
    ['diff.named.textconv', program],
    ['diff.noprefix', 'true'],
    ['diff.context', '0'],
    ['color.ui', 'always'],
    ['color.diff', 'always'],
    ['core.attributesFile', file('.git/global-attributes')],
  ])
    await git('config', `--${scope}`, key!, value!);

  const patch = await patchOf(() => {
    write('a.txt', 'one\nthree\n');
    // Of another size, which says it changed however soon after it was staged it is written
    write('b.txt', 'three\n');
  });

  expect(said(patch)).toEqual(['diff --git a/a.txt b/a.txt', ' one', '-two', '+three', 'diff --git a/b.txt b/b.txt', '-one', '+three']);
  expect(fs.existsSync(ran), 'a program the configuration names was run').toBe(false);
});

it("leaves the repository's index as it is, and reads past a lock held on it", async () => {
  const from = await cliService.git.checkpoint({ cwd: directory });
  write('a.txt', 'one\nthree\n');
  const to = await cliService.git.checkpoint({ cwd: directory, paths: ['a.txt'] });
  // As old as a file can be and holding what it did, which is what a git that may write the index refreshes it for
  fs.utimesSync(file('b.txt'), 1, 1);
  const index = fs.readFileSync(file('.git/index'));
  fs.writeFileSync(file('.git/index.lock'), '');

  expect(said(await cliService.git.diffBetween(from.id, to.id, { cwd: directory, paths: ['a.txt'] }))).toContain('+three');

  expect(fs.readFileSync(file('.git/index')).equals(index)).toBe(true);
});

it('refuses what is not the id of a copy', async () => {
  const { id } = await cliService.git.checkpoint({ cwd: directory });

  await expect(cliService.git.diffBetween('--output=x', id, { cwd: directory, paths: ['a.txt'] })).rejects.toThrow('Invalid checkpoint');
  await expect(cliService.git.diffBetween(id, '0'.repeat(40), { cwd: directory, paths: ['a.txt'] })).rejects.toThrow();
});
