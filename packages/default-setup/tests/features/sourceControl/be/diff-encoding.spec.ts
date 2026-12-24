// The two sides of a change are read as UTF-8, whatever the file's bytes are. What is typed into a change that is not
// staged is saved over the file, so its answer says when the file is in another encoding.
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import type { GitDiff } from '#features/sourceControl/be/types.ts';
import { answered } from '../../../_support/asks.ts';

let directory: string;
beforeEach(() => {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'diff-encoding-')));
});
afterEach(() => {
  resetTestData();
  fs.rmSync(directory, { recursive: true, force: true });
});

const git = (...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: directory });
const write = (bytes: Buffer | string) => fs.writeFileSync(path.join(directory, 'a.txt'), bytes);

/** Reads the change of a file whose last commit is `committed`, on the side asked for */
async function changeOf(committed: Buffer | string, now: Buffer | string) {
  await git('init', '--quiet');
  write(committed);
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'first');
  write(now);
  const app = await startApp({ systems: [] });
  return (staged: boolean): Promise<GitDiff> => answered(app.ask('sourceControl', 'readDiff', { directory, path: 'a.txt', staged }));
}

it('says that the file of a change is not UTF-8 where what is typed would be saved over it', async () => {
  const read = await changeOf('cafe\n', Buffer.from('caf\xe9\n', 'latin1'));
  expect(await read(false)).toMatchObject({ originalContent: 'cafe\n', modifiedContent: 'caf\uFFFD\n', isOtherEncoding: true });

  await git('add', '.');
  expect(await read(true)).toMatchObject({ originalContent: 'cafe\n', modifiedContent: 'caf\uFFFD\n' });
  expect(await read(true)).not.toHaveProperty('isOtherEncoding');
});

it('knows a file that holds the character for what could not be read', async () => {
  const read = await changeOf('cafe\n', 'caf\uFFFD\n');
  expect(await read(false)).toMatchObject({ modifiedContent: 'caf\uFFFD\n' });
  expect(await read(false)).not.toHaveProperty('isOtherEncoding');
});

it('leaves out the byte order mark, which is no part of a text', async () => {
  const read = await changeOf('\uFEFFone\n', '\uFEFFtwo\n');
  expect(await read(false)).toMatchObject({ originalContent: 'one\n', modifiedContent: 'two\n' });
});
