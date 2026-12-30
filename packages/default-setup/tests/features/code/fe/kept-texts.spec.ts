// Text typed into the tabs of the code surface that nobody saved, over a window that closes and opens again: its tabs hold
// it as before, against what is on disk by then, until it is saved or its tab is closed without it.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import { ref } from '#generated/ref.ts';
import { FOLDER, startCode, type CodeSurface } from './_support/code-surface.ts';

let h: CodeSurface;
beforeEach(async () => {
  localStorage.clear();
  startFeTestRuntime({ prompts: fakePrompts(), settings: fakeSettings() });
  h = await startCode();
});
afterEach(() => {
  h.stop();
  stopFeTestRuntime();
});

const reopen = async (options?: Parameters<typeof startCode>[0]) => {
  h.stop();
  h = await startCode(options);
};
const keptOnes = () => surfaceDrafts(ref('code')).names();
const isGone = (path: string) => h.latestOf('readFile', path).refuse('File not found', { kind: 'file', code: 'NOT_FOUND' });

const openDiff = async (path: string, content: string, isStaged = false) => {
  h.send({ type: 'OPEN_DIFF', folder: FOLDER, path, isStaged });
  await diffRead(path, content);
};
const diffRead = (path: string, modifiedContent: string) =>
  h.latestOf('readDiff', path).answer({ path, staged: false, originalContent: '', modifiedContent });

it('has what was typed into a file again, as text nobody saved, and only that', async () => {
  await h.open('/work/a.ts', 'one\n');
  await h.open('/work/b.ts', 'one\n');
  h.type('/work/a.ts', 'one\ntyped\n');

  await reopen();

  expect(h.names()).toEqual(['a.ts', 'b.ts']);
  expect(h.inFront(), 'the tab that was in front is').toBe('b.ts');
  expect(h.tab('/work/a.ts').isUnsaved).toBe(true);
  expect(h.held('/work/a.ts').text, 'it is there before its file is read').toMatchObject({ text: 'one\ntyped\n', base: 'one\n' });
  await h.landed('/work/a.ts', 'one\n');
  await h.landed('/work/b.ts', 'one\n');
  expect(h.held('/work/a.ts').text?.text).toBe('one\ntyped\n');
  expect(h.tab('/work/a.ts')).toMatchObject({ isUnsaved: true });
  expect(h.tab('/work/a.ts').isBehind).toBeFalsy();
  expect(h.tab('/work/b.ts').isUnsaved).toBeFalsy();

  h.send({ type: 'SAVE_TAB', id: h.tab('/work/a.ts').id });
  expect(h.latestAsk('writeFile').event).toMatchObject({ path: '/work/a.ts', content: 'one\ntyped\n' });
  await h.latestAsk('writeFile').answer(undefined);
  expect(h.tab('/work/a.ts').isUnsaved).toBe(false);
  expect(keptOnes()).toEqual([]);
});

it('says of a file that was changed meanwhile that it was, and keeps what was typed', async () => {
  await h.open('/work/a.ts', 'one\n');
  h.type('/work/a.ts', 'one\ntyped\n');

  await reopen();
  await h.landed('/work/a.ts', 'by something else\n');

  expect(h.held('/work/a.ts').text).toEqual({ text: 'one\ntyped\n', base: 'one\n', disk: 'by something else\n' });
  expect(h.tab('/work/a.ts')).toMatchObject({ isUnsaved: true, isBehind: true });
});

it('lets go of what was typed once something else wrote the same into the file', async () => {
  await h.open('/work/a.ts', 'one\n');
  h.type('/work/a.ts', 'one\ntyped\n');

  await reopen();
  await h.landed('/work/a.ts', 'one\ntyped\n');

  expect(h.tab('/work/a.ts').isUnsaved).toBe(false);
  expect(keptOnes()).toEqual([]);
});

it('keeps the tab of a file that is gone by now for what was typed into it, and none of another', async () => {
  await h.open('/work/typed.ts', 'one\n');
  h.type('/work/typed.ts', 'typed\n');
  await h.open('/work/other.ts', 'one\n');
  await h.open('/work/front.ts', 'one\n');

  await reopen();
  await isGone('/work/typed.ts');
  await isGone('/work/other.ts');

  expect(h.names()).toEqual(['typed.ts', 'front.ts']);
  expect(h.held('/work/typed.ts')).toMatchObject({ text: { text: 'typed\n' }, failure: 'File not found' });
});

it('has the change of a file again that was typed into, behind the tabs there are, and no other change', async () => {
  await h.open('/work/a.ts', 'one\n');
  await openDiff('src/typed.ts', 'one\n');
  h.type('src/typed.ts', 'one\ntyped\n');
  await openDiff('src/read.ts', 'one\n');

  await reopen();

  expect(h.names()).toEqual(['a.ts', 'typed.ts (unstaged)']);
  expect(h.inFront()).toBe('a.ts');
  await diffRead('src/typed.ts', 'one\n');
  expect(h.held('src/typed.ts').text?.text).toBe('one\ntyped\n');
  h.send({ type: 'SAVE_TAB', id: h.tab('src/typed.ts').id });
  expect(h.latestAsk('writeFile').event).toMatchObject({ path: 'src/typed.ts', content: 'one\ntyped\n', checkoutOf: FOLDER });
});

it('is in front with the change that was typed into where that was the only tab', async () => {
  await openDiff('src/typed.ts', 'one\n');
  h.type('src/typed.ts', 'one\ntyped\n');
  await reopen();
  expect(h.inFront()).toBe('typed.ts (unstaged)');
});

it('has the text where its file was moved to', async () => {
  await h.open('/work/a.ts', 'one\n');
  h.type('/work/a.ts', 'typed\n');
  h.send({ type: 'EXPLORER_FILES_MOVED', moved: [{ from: '/work/a.ts', to: '/work/b.ts' }] });

  await reopen();

  expect(h.names()).toEqual(['b.ts']);
  expect(h.held('/work/b.ts').text?.text).toBe('typed\n');
});

it('keeps nothing of a tab that was closed without saving, nor of one whose file was deleted', async () => {
  await h.open('/work/a.ts', 'one\n');
  h.type('/work/a.ts', 'typed\n');
  await h.open('/work/b.ts', 'one\n');
  h.type('/work/b.ts', 'typed\n');
  expect(keptOnes()).toHaveLength(2);

  h.close('/work/a.ts');
  expect(keptOnes(), 'it is still asked about').toHaveLength(2);
  h.send({ type: 'DISCARD_CLOSING' });
  expect(keptOnes()).toHaveLength(1);
  h.send({ type: 'EXPLORER_FILE_DELETED', path: '/work/b.ts' });
  expect(keptOnes()).toEqual([]);

  await reopen();
  expect(h.names()).toEqual([]);
});

it('has what was typed in a window of its own there again', async () => {
  await h.open('/work/a.ts', 'one\n');
  await reopen({ ownsAppLayout: false });
  await h.landed('/work/a.ts', 'one\n');
  h.type('/work/a.ts', 'typed there\n');
  await h.open('/work/b.ts', 'one\n');
  h.type('/work/b.ts', 'typed there too\n');

  await reopen({ ownsAppLayout: false });

  expect(h.names()).toEqual(['a.ts', 'b.ts']);
  expect(h.held('/work/a.ts').text?.text).toBe('typed there\n');
  expect(h.held('/work/b.ts').text?.text).toBe('typed there too\n');
});

it('starts all the same over a draft it can make nothing of', async () => {
  const drafts = surfaceDrafts(ref('code'));
  drafts.set('text:file:odd', { path: '/work/a.ts' });
  drafts.set('text:file:empty', { tab: { kind: 'file', id: 'file:empty', path: '/work/a.ts' } });
  await reopen();
  expect(h.names()).toEqual([]);
  expect(keptOnes()).toEqual([]);
});
