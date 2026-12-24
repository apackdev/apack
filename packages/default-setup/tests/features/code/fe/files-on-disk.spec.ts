// What a window makes of a file's bytes: the code surface in the app's shell, over the app's backend and a folder on disk.
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Value } from '@apackdev/state';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData, startApp, startShell } from '@apackdev/testing/harness';
import type { OpenFile } from '#features/code/fe/contract.ts';
import codeState, { type CodeShape } from '#features/code/fe/state.ts';
import { settingsOf } from '#generated/settings.ts';

let folder: string;
beforeEach(() => {
  localStorage.clear();
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'files-on-disk-')));
});
afterEach(() => {
  resetTestData();
  fs.rmSync(folder, { recursive: true, force: true });
});

const at = (name: string) => path.join(folder, name);
const bytesOf = (name: string) => fs.readFileSync(at(name));

/** A window on the code surface, over the folder with these files in it */
async function openWindow(files: Record<string, Buffer>) {
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(at(name), bytes);
  settingsOf('code').set({ path: ['baseDirectory'], value: folder });
  await startApp({ systems: ['code'] });
  const shell = await startShell({ surfaces: { code: { state: codeState } } });
  const send = (event: Parameters<typeof shell.sendToSurface>[1]) => shell.sendToSurface('code', event);
  const tab = (name: string) =>
    (shell.readSurface<Value<CodeShape>['data']>('code').data.openFiles as readonly OpenFile[]).find(({ path }) => path === at(name));
  return {
    send,
    tab,
    async open(name: string) {
      send({ type: 'explorer.OPEN_FILE', path: at(name) });
      await settles(() => expect(tab(name)).toBeDefined());
    },
    /** Types into an open file, saves it, and waits until that is on the disk and the tab knows */
    async save(name: string, content: string) {
      send({ type: 'UPDATE_TAB_CONTENT', path: at(name), content });
      send({ type: 'SAVE_TAB', path: at(name) });
      await settles(() => expect(tab(name)).toMatchObject({ content, modified: false }));
    },
  };
}

it('leaves a file that is not UTF-8 as it is, saved or closed', async () => {
  const LATIN_1 = Buffer.from('na\xefve caf\xe9\n', 'latin1');
  const window = await openWindow({ 'old.txt': LATIN_1, 'other.txt': Buffer.from('one\n') });
  await window.open('other.txt');
  await window.save('other.txt', 'two\n');
  await window.open('old.txt');
  expect(window.tab('old.txt')).toMatchObject({ content: 'na\uFFFDve caf\uFFFD\n', isOtherEncoding: true });

  window.send({ type: 'SAVE_ACTIVE_FILE' });
  // Once a save that was asked for after it is done, so would this one be
  await window.save('other.txt', 'three\n');
  expect(bytesOf('old.txt')).toEqual(LATIN_1);

  window.send({ type: 'CLOSE_ACTIVE_TAB' });
  await window.save('other.txt', 'four\n');
  expect(window.tab('old.txt')).toBeUndefined();
  expect(bytesOf('old.txt')).toEqual(LATIN_1);
});

it('saves what was typed after the byte order mark that its file begins with', async () => {
  const window = await openWindow({ 'marked.txt': Buffer.from('\uFEFFone\n') });
  await window.open('marked.txt');
  expect(window.tab('marked.txt')).toMatchObject({ content: 'one\n' });

  await window.save('marked.txt', 'one\ntwo\n');

  expect(bytesOf('marked.txt')).toEqual(Buffer.from('\uFEFFone\ntwo\n'));
});
