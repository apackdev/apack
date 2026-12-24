// What the code surface draws for the tab in front, where that is a text or a diff: one editor for every text, and one
// for each diff while it is in front, over a stand-in for Monaco (`_support/monaco.ts`)
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { OpenFile } from '#features/code/fe/contract.ts';
import { diffTab } from '#features/code/fe/utils/diff-tabs.ts';
import { provide as providePackState } from '#generated/fe.ts';
import { fake } from '../../../../_support/monaco.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { startMachine } from '../_support/asks.ts';

vi.mock('monaco-editor', async () => (await import('../../../../_support/monaco.ts')).monaco);
vi.mock('#features/code/fe/canvas/Tabs.vue', () => ({ default: { render: () => null } }));
vi.mock('#features/code/fe/canvas/TerminalView.vue', () => ({ default: { render: () => null } }));

const codeState = (await import('#features/code/fe/state.ts')).default;
const { default: FileEditor } = await import('#features/code/fe/canvas/FileEditor.vue');

const file = (path: string, content: string): OpenFile => ({ path, content, originalContent: content, modified: false });
const NOTES = file('/work/notes.md', 'notes');
const CODE = file('/work/src/index.ts', 'code');
const OTHER_ENCODING = "This file isn't UTF-8 text, so it can only be read here. Saving it would change its bytes.";
const note = () => document.querySelector('[role="note"]')?.textContent?.trim();
const change = (staged: boolean) => diffTab({ path: 'src/index.ts', staged, originalContent: 'old', modifiedContent: 'code' }, '/work');

let machine: ReturnType<typeof start>;
const start = () => startMachine(codeState, { id: 'default-setup/code' });
beforeEach(() => {
  startFeTestRuntime();
  fake.empty();
  machine = start();
});
afterEach(() => {
  unmountAll();
  machine.stop();
  stopFeTestRuntime();
});

async function open(...openFiles: OpenFile[]) {
  const changed: string[][] = [];
  const ready = vi.fn();
  const props = shallowReactive<Record<string, unknown>>({
    openFiles,
    activeFilePath: openFiles[0]!.path,
    baseDirectory: '/work',
    tabGroups: [],
    onEditorReady: ready,
    onContentChange: (path: string, content: string) => changed.push([path, content]),
  });
  await mount(FileEditor, props, (app) => providePackState(app, machine.sys));
  await vi.waitFor(() => expect(ready).toHaveBeenCalled());
  const show = async (tab: OpenFile) => {
    props.activeFilePath = tab.path;
    await nextTick();
    await nextTick();
  };
  return { changed, ready, show };
}

it('keeps the texts and what can be undone in them while a diff is in front', async () => {
  const { show, ready } = await open(NOTES, change(true));
  const [editor] = fake.editors;
  const notes = editor!.model!;
  notes.type('!');
  editor!.line = 40;

  await show(change(true));
  await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
  expect(fake.diffs).toHaveLength(1);
  expect(notes.disposed).toBe(false);

  await show(NOTES);
  expect(fake.diffs[0]!.disposed).toBe(true);
  expect(fake.editors).toEqual([editor]);
  expect(editor!.model).toBe(notes);
  expect(editor!.line).toBe(40);
  expect(notes.undone).toEqual(['notes']);
});

it('opens a file from its diff at the place the diff was read at, and another file at its own', async () => {
  const { show } = await open(change(true), CODE, NOTES);
  fake.diffs[0]!.modified.line = 120;
  await show(CODE);
  const [editor] = fake.editors;
  expect(editor!.line).toBe(120);

  await show(change(true));
  fake.diffs[1]!.modified.line = 7;
  await show(NOTES);
  expect(editor!.line).toBe(1);
});

it('types into the change that is not staged, and only reads the one that is', async () => {
  const { show, changed } = await open(change(false), change(true));
  expect(fake.diffs[0]!.options).toMatchObject({ readOnly: false });
  fake.diffs[0]!.modified.model!.type('!');
  expect(changed).toEqual([[change(false).path, 'code!']]);

  await show(change(true));
  await vi.waitFor(() => expect(fake.diffs).toHaveLength(2));
  expect(fake.diffs[1]!.options).toMatchObject({ readOnly: true });
  expect(fake.models.at(-1)).toMatchObject({ language: 'typescript' });
});

it('only reads a file that is not UTF-8, and says why while it is in front', async () => {
  const { show } = await open({ ...file('/work/old.txt', 'caf\uFFFD'), isOtherEncoding: true }, NOTES);
  const [editor] = fake.editors;
  expect(editor!.options).toMatchObject({ readOnly: true });
  expect(note()).toBe(OTHER_ENCODING);

  await show(NOTES);
  expect(editor!.options).toMatchObject({ readOnly: false });
  expect(note()).toBeUndefined();
});

it('only reads the change of a file that is not UTF-8, and says why', async () => {
  await open(
    diffTab({ path: 'old.txt', staged: false, originalContent: '', modifiedContent: 'caf\uFFFD', isOtherEncoding: true }, '/work'),
  );
  expect(fake.diffs[0]!.options).toMatchObject({ readOnly: true });
  expect(note()).toBe(OTHER_ENCODING);
});

it('only reads the change of a file that is no text, though it is not staged', async () => {
  await open(diffTab({ path: 'src/program', staged: false, originalContent: '', modifiedContent: 'a\0b' }, '/work'));
  expect(fake.diffs[0]!.options).toMatchObject({ readOnly: true });
});
