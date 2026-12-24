// The one editor behind every open text: what each tab keeps while another is in front, over a stand-in for Monaco
// (`_support/monaco.ts`) and the surface's real states.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import TextEditor from '#features/code/fe/canvas/TextEditor.vue';
import { provide as providePackState } from '#generated/fe.ts';
import { fake } from '../../../../_support/monaco.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

vi.mock('monaco-editor', async () => (await import('../../../../_support/monaco.ts')).monaco);
vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

const FOLDER = '/work';
const NOTES = '/work/notes.md';
const CODE = '/work/index.ts';

let h: CodeSurface;
beforeEach(async () => {
  localStorage.clear();
  startFeTestRuntime({ catalog: { dsl: () => [], subscribe: () => () => {} } as never });
  fake.empty();
  h = await startCode({ baseDirectory: FOLDER });
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
});

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await nextTick();
};

/** The editor with the text of the tab `named` in front, or of none */
async function draw(named?: string) {
  const onShow = vi.fn();
  const idOf = (one?: string) => (one === undefined ? undefined : h.tab(one).id);
  const props = shallowReactive<Record<string, unknown>>({ shown: idOf(named), onShow });
  await mount(TextEditor, props, (app) => providePackState(app, h.sys));
  await vi.waitFor(() => expect(fake.editors).toHaveLength(1));
  await settle();
  const show = async (one?: string) => {
    props.shown = idOf(one);
    await settle();
  };
  return { editor: fake.editors[0], onShow, show };
}
const modelOf = (path: string) => fake.models.find((model) => model.uri.toString() === `file://${path}` && !model.disposed);
const openBoth = async () => {
  await h.open(NOTES, 'notes');
  await h.open(CODE, 'code');
};
const showAction = async (params: object) => {
  h.send({ type: 'codeActions.OPEN_ACTION', actionId: 'Action-1' });
  await h.latestAsk('readScript').answer({ name: 'Greet', code: '', params });
};

it('keeps a text as it was left: what can be undone in it, and where it was scrolled to', async () => {
  await openBoth();
  const { editor, show } = await draw(NOTES);
  // A text is read in once its tab is shown
  expect(modelOf(CODE)).toBeUndefined();
  const notes = modelOf(NOTES)!;
  notes.type('!');
  editor.line = 40;

  await show(CODE);
  expect(editor.model).toBe(modelOf(CODE));
  expect(editor.model).toMatchObject({ language: 'typescript' });
  expect(editor.line).toBe(1);
  // Another tab in front that holds no text
  await show();
  expect(editor.model).toBeNull();

  await show(NOTES);
  expect(editor.model).toBe(notes);
  expect(editor.line).toBe(40);
  expect(notes.undone).toEqual(['notes']);
  expect(h.held(NOTES).text?.text).toBe('notes!');
});

it('follows a file that changed elsewhere, in front or not, without having it typed', async () => {
  await openBoth();
  const { show } = await draw(NOTES);
  await show(CODE);

  for (const [path, text] of [
    [NOTES, 'new notes'],
    [CODE, 'new code'],
  ]) {
    await h.changedOnDisk(path);
    await h.landed(path, text);
  }
  await settle();

  expect([modelOf(NOTES)!.getValue(), modelOf(CODE)!.getValue()]).toEqual(['new notes', 'new code']);
  expect([h.tab(NOTES), h.tab(CODE)].map(({ isUnsaved }) => Boolean(isUnsaved))).toEqual([false, false]);
});

it('lets a text go with its tab, and reads it in again when it is opened again', async () => {
  await openBoth();
  const { editor, show } = await draw(NOTES);
  const notes = modelOf(NOTES)!;
  h.close(NOTES);
  await show(CODE);
  expect(notes.disposed).toBe(true);
  expect(editor.model).toBe(modelOf(CODE));

  await h.open(NOTES, 'notes');
  await show(NOTES);
  expect(editor.model).toBe(modelOf(NOTES));

  unmountAll();
  expect(editor.disposed).toBe(true);
  expect(fake.models.every((model) => model.disposed)).toBe(true);
});

it('reads a text in anew under the name its file was given, with what was typed', async () => {
  await h.open('/work/notes.txt', 'notes');
  const { editor } = await draw('/work/notes.txt');
  modelOf('/work/notes.txt')!.type('!');

  h.tell('explorer', { type: 'explorer.RENAME_FILE', oldPath: '/work/notes.txt', newPath: CODE });
  await h.latestAsk('renameFile').answer(undefined);
  await h.landed(CODE, 'notes');
  await settle();

  expect(modelOf('/work/notes.txt')).toBeUndefined();
  expect(editor.model).toBe(modelOf(CODE));
  expect(editor.model).toMatchObject({ language: 'typescript' });
  expect(editor.model!.getValue()).toBe('notes!');
});

it('gives a script what it may name, and suggests in it and not in a file', async () => {
  await h.open(NOTES, 'notes');
  await showAction({ thread: { type: 'string' } });
  const { editor, show } = await draw('Action-1');
  expect(editor.model!.language).toBe('typescript');
  expect([...fake.libs.values()].join()).toContain('const params: { "thread": string;');
  expect(editor.options).toMatchObject({ suggestOnTriggerCharacters: true });

  await showAction({ note: { type: 'string' } });
  await settle();
  expect([...fake.libs.values()].join()).toContain('const params: { "note": string;');

  await show(NOTES);
  expect(editor.options).toMatchObject({ suggestOnTriggerCharacters: false });
});

it('goes to the line a file was opened at, once it is there and also when it is in front already', async () => {
  h.click(CODE, { at: { line: 12, column: 3 } });
  const { editor } = await draw(CODE);
  expect(editor.model, 'it is still being read').toBeNull();
  await h.landed(CODE, 'code');
  await settle();
  expect(editor.at).toEqual({ lineNumber: 12, column: 3 });
  expect(h.held(CODE).goTo).toBeUndefined();

  h.click(CODE, { at: { line: 30, column: 1 } });
  await settle();
  expect(editor.at).toEqual({ lineNumber: 30, column: 1 });
});

it('only reads what is not UTF-8, and is typed into again once the file is', async () => {
  h.click('/work/old.txt');
  await h.landed('/work/old.txt', 'caf\uFFFD', 'other-encoding');
  const { editor } = await draw('/work/old.txt');
  expect(editor.model!.getValue()).toBe('caf\uFFFD');
  expect(editor.options).toMatchObject({ readOnly: true });

  await h.changedOnDisk('/work/old.txt');
  await h.landed('/work/old.txt', 'café');
  await settle();
  expect(editor.model!.getValue()).toBe('café');
  expect(editor.options).toMatchObject({ readOnly: false });
});

it('says a text is in front, and names who last changed each line of the file that was asked about', async () => {
  await openBoth();
  const { editor, onShow, show } = await draw(NOTES);
  expect(onShow).toHaveBeenCalledOnce();
  h.tell('commit', { type: 'commit.SHOW_BLAME', path: 'notes.md' });
  await h.latestAsk('readBlame').answer([{ line: 2, author: 'Ada', date: '2026-12-01T10:00:00Z', summary: 'Start', commit: 'abcdef012' }]);
  await settle();
  expect(editor.decorations).toEqual(['2: Ada            2026-12-01']);

  await show(CODE);
  expect(onShow).toHaveBeenCalledTimes(2);
  expect(editor.decorations).toEqual([]);
  await show(NOTES);
  expect(editor.decorations).toHaveLength(1);
  h.tell('commit', { type: 'commit.CLEAR_BLAME' });
  await settle();
  expect(editor.decorations).toEqual([]);
});

it('takes its action out of Monaco as it goes, which would keep the editor otherwise', async () => {
  await h.open(CODE, 'code');
  const { editor } = await draw(CODE);
  expect([...editor.actions]).toEqual(['insert-console-log']);
  unmountAll();
  expect(editor.disposed).toBe(true);
  expect([...editor.actions]).toEqual([]);
});
