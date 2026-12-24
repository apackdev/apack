// A wait for a file to be another version than the one an editor shows. A file event only says to look, so these cases
// have the files looked at (`checkOpenFiles`) and never wait on the platform delivering one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { FSWatcher } from 'chokidar';
import { checkOpenFiles, otherVersion, versionOf } from '#features/code/be/open-files.ts';

let directory: string;
let file: string;
const waits: AbortController[] = [];

beforeEach(() => {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'open-files-')));
  file = path.join(directory, 'notes.txt');
  replace('one\n');
});
afterEach(() => {
  for (const wait of waits.splice(0)) wait.abort();
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  fs.rmSync(directory, { recursive: true, force: true });
});

/** Puts a file in the other's place at once, so it is only ever seen as it was or as it is now */
function replace(content: string) {
  fs.writeFileSync(`${file}.new`, content);
  fs.renameSync(`${file}.new`, file);
}
const versionNow = () => versionOf(fs.statSync(file));
function waitFor(version: string) {
  const wait = new AbortController();
  waits.push(wait);
  return { changed: otherVersion(file, version, wait.signal), stop: (reason: unknown) => wait.abort(reason) };
}

it('goes on while the file is as it was, and answers with the version that came after', async () => {
  const before = versionNow();
  const { changed } = waitFor(before);
  checkOpenFiles();
  checkOpenFiles();

  replace('one\ntwo\n');
  checkOpenFiles();

  expect(await changed).toBe(versionNow());
  expect(versionNow()).not.toBe(before);
});

it('goes on while the file is gone, until it is back', async () => {
  const { changed } = waitFor(versionNow());
  fs.rmSync(file);
  checkOpenFiles();

  replace('back\n');
  checkOpenFiles();

  expect(await changed).toBe(versionNow());
});

it('is over at once for a file written since it was read', async () => {
  const read = versionNow();
  replace('written before anybody waited\n');

  expect(await waitFor(read).changed).toBe(versionNow());
});

it('looks once the watch stands, for what was written while it was made', async () => {
  // Watches nothing, so it stands when this case says so
  const add = vi.spyOn(FSWatcher.prototype, 'add').mockReturnThis();
  const stat = vi.spyOn(fs.promises, 'stat');
  syncBuiltinESMExports();
  const { changed } = waitFor(versionNow());
  const [watcher] = add.mock.contexts as FSWatcher[];
  await stat.mock.results[0]!.value;

  replace('written after the first look\n');
  watcher!.emit('ready');

  expect(await changed).toBe(versionNow());
});

it('looks when the platform reports an event for the file', async () => {
  const add = vi.spyOn(FSWatcher.prototype, 'add');
  const close = vi.spyOn(FSWatcher.prototype, 'close');
  const { changed } = waitFor(versionNow());
  const [watcher] = add.mock.contexts as FSWatcher[];

  replace('one\ntwo\nthree\n');
  watcher!.emit('all', 'change', file);

  expect(await changed).toBe(versionNow());
  expect(close.mock.contexts[0], 'and nothing is watched once nobody waits').toBe(watcher);
});

it('ends alone when whoever waits stops, and has nothing watched for them', async () => {
  const add = vi.spyOn(FSWatcher.prototype, 'add');
  const close = vi.spyOn(FSWatcher.prototype, 'close');
  const closed = waitFor(versionNow());
  const open = waitFor(versionNow());
  const [watcher] = add.mock.contexts as FSWatcher[];

  closed.stop(new Error('the tab was closed'));
  await expect(closed.changed).rejects.toThrow('the tab was closed');
  expect(close.mock.contexts).toHaveLength(1);
  expect(close.mock.contexts[0]).toBe(watcher);

  replace('for whoever still waits\n');
  checkOpenFiles();
  expect(await open.changed).toBe(versionNow());
});
