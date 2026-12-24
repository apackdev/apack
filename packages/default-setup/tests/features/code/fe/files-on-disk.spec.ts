// What a window makes of a file's bytes: the code surface in the app's shell, over the app's backend and a folder on disk.
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AllStarts, Handle, HandleOf, Read } from '@apackdev/state';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData, startApp, startShell } from '@apackdev/tools/testing/harness';
import codeState, { type CodeEvent, type CodeShape } from '#features/code/fe/state.ts';
import type { fileState } from '#features/code/fe/tabs/file.ts';
import type { CodeTab } from '#features/code/fe/tabs/tabs.ts';
import { ref } from '#generated/ref.ts';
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
  const code: Handle<unknown, CodeEvent, {}, AllStarts<CodeShape>> = { ref: ref('code') };
  const send = (event: CodeEvent) => shell.stateSystem.send(code, event);
  const tab = (name: string): Read<CodeTab> | undefined =>
    shell.readSurface<CodeShape['data']>('code').data.tabs.tabs.find((one) => one.kind === 'file' && one.path === at(name));
  const stateOf = (name: string): HandleOf<typeof fileState> => shell.stateSystem.child(code, 'file', tab(name)!.id);
  const file = (name: string) => shell.stateSystem.read(stateOf(name))?.data;
  return {
    send,
    tab,
    file,
    async open(name: string) {
      send({ type: 'OPEN_FILE', path: at(name) });
      send({ type: 'KEEP_TAB', id: tab(name)!.id });
      await settles(() => expect(file(name)?.kind).toBeDefined());
    },
    /** Types into an open file, saves it, and waits until that is on the disk and the tab knows */
    async save(name: string, text: string) {
      shell.stateSystem.send(stateOf(name), { type: 'TYPED', text });
      expect(tab(name)!.isUnsaved).toBe(true);
      send({ type: 'SAVE_TAB', id: tab(name)!.id });
      await settles(() => expect(tab(name)!.isUnsaved).toBeFalsy());
    },
  };
}

it('leaves a file that is not UTF-8 as it is, saved or closed', async () => {
  const LATIN_1 = Buffer.from('na\xefve caf\xe9\n', 'latin1');
  const window = await openWindow({ 'old.txt': LATIN_1, 'other.txt': Buffer.from('one\n') });
  await window.open('other.txt');
  await window.save('other.txt', 'two\n');
  await window.open('old.txt');
  expect(window.file('old.txt')).toMatchObject({ kind: 'other-encoding', content: 'na\uFFFDve caf\uFFFD\n' });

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
  expect(window.file('marked.txt')?.text).toMatchObject({ text: 'one\n' });

  await window.save('marked.txt', 'one\ntwo\n');

  expect(bytesOf('marked.txt')).toEqual(Buffer.from('\uFEFFone\ntwo\n'));
});

it('follows a file that something else writes, and keeps what was typed into it', async () => {
  const window = await openWindow({ 'a.txt': Buffer.from('one\n'), 'b.txt': Buffer.from('one\n') });
  await window.open('a.txt');
  await window.open('b.txt');

  fs.writeFileSync(at('a.txt'), 'by something else\n');
  await settles(() => expect(window.file('a.txt')?.text?.text).toBe('by something else\n'));

  await window.save('b.txt', 'typed\n');
  expect(bytesOf('b.txt').toString()).toBe('typed\n');
});
