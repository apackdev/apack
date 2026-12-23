// The one editor behind every open text: what each tab keeps while another is in front, over a stand-in for Monaco
// (`_support/monaco.ts`)
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import TextEditor, { type TextTab } from '#features/code/fe/canvas/TextEditor.vue';
import { fake } from '../../../../_support/monaco.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';

vi.mock('monaco-editor', async () => (await import('../../../../_support/monaco.ts')).monaco);

beforeEach(() => {
  startFeTestRuntime({ catalog: { dsl: () => [], subscribe: () => () => {} } as never });
  fake.empty();
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const NOTES: TextTab = { path: '/work/notes.md', content: 'notes' };
const CODE: TextTab = { path: '/work/index.ts', content: 'code' };

/** The editor over `tabs`, whose tabs can be changed afterwards */
async function open(tabs: TextTab[], shown: string) {
  const changes: string[][] = [];
  const show = vi.fn();
  const props = shallowReactive<Record<string, unknown> & { tabs: TextTab[]; shown?: string }>({
    tabs,
    shown,
    onShow: show,
    onChange: (path: string, content: string) => {
      changes.push([path, content]);
      props.tabs = props.tabs.map((tab) => (tab.path === path ? { ...tab, content } : tab));
    },
  });
  await mount(TextEditor, props);
  await vi.waitFor(() => expect(fake.editors).toHaveLength(1));
  await nextTick();
  const modelOf = (path: string) => fake.models.find((model) => model.uri.toString() === `file://${path}` && !model.disposed);
  return { props, editor: fake.editors[0], modelOf, changes, show };
}

it('keeps a text as it was left: what can be undone in it, and where it was scrolled to', async () => {
  const { props, editor, modelOf, changes } = await open([NOTES, CODE], NOTES.path);
  // A text is read in once its tab is shown
  expect(modelOf(CODE.path)).toBeUndefined();
  const notes = modelOf(NOTES.path)!;
  notes.type('!');
  editor.line = 40;

  props.shown = CODE.path;
  await nextTick();
  expect(editor.model).toBe(modelOf(CODE.path));
  expect(editor.model).toMatchObject({ language: 'typescript' });
  expect(editor.line).toBe(1);
  // Another tab in front that holds no text
  props.shown = undefined;
  await nextTick();
  expect(editor.model).toBeNull();

  props.shown = NOTES.path;
  await nextTick();
  expect(editor.model).toBe(notes);
  expect(editor.line).toBe(40);
  expect(notes.undone).toEqual(['notes']);
  expect(changes).toEqual([[NOTES.path, 'notes!']]);
});

it('follows a file that changed elsewhere, in front or not, and tells no one', async () => {
  const { props, modelOf, changes } = await open([NOTES, CODE], NOTES.path);
  props.shown = CODE.path;
  await nextTick();
  props.tabs = [
    { ...NOTES, content: 'new notes' },
    { ...CODE, content: 'new code' },
  ];
  await nextTick();
  expect([modelOf(NOTES.path)!.getValue(), modelOf(CODE.path)!.getValue()]).toEqual(['new notes', 'new code']);
  expect(changes).toEqual([]);
});

it('lets a text go with its tab, and reads it in again when it is opened again', async () => {
  const { props, editor, modelOf } = await open([NOTES, CODE], NOTES.path);
  const notes = modelOf(NOTES.path)!;
  Object.assign(props, { tabs: [CODE], shown: CODE.path });
  await nextTick();
  expect(notes.disposed).toBe(true);
  expect(editor.model).toBe(modelOf(CODE.path));

  Object.assign(props, { tabs: [CODE, NOTES], shown: NOTES.path });
  await nextTick();
  expect(editor.model).toBe(modelOf(NOTES.path));

  unmountAll();
  expect(editor.disposed).toBe(true);
  expect(fake.models.every((model) => model.disposed)).toBe(true);
});

it('gives a script what it may name, and suggests in it and not in a file', async () => {
  const script: TextTab = { path: 'action:one', content: '', script: { type: 'action', params: { thread: { type: 'string' } } } };
  const { props, editor, modelOf } = await open([script, NOTES], script.path);
  expect(modelOf(script.path)!.language).toBe('typescript');
  expect([...fake.libs.values()].join()).toContain('const params: { "thread": string;');
  expect(editor.options).toMatchObject({ suggestOnTriggerCharacters: true });

  props.tabs = [{ ...script, script: { type: 'action', params: { note: { type: 'string' } } } }, NOTES];
  await nextTick();
  expect([...fake.libs.values()].join()).toContain('const params: { "note": string;');

  props.shown = NOTES.path;
  await nextTick();
  expect(editor.options).toMatchObject({ suggestOnTriggerCharacters: false });
});

it('says a text is there to go to a line of, and names who last changed each line of it', async () => {
  const { props, editor, show } = await open([NOTES, CODE], NOTES.path);
  expect(show).toHaveBeenCalledOnce();
  props.blame = [{ line: 2, label: 'Ada, yesterday', title: 'Start' }];
  await nextTick();
  expect(editor.decorations).toEqual(['2: Ada, yesterday']);

  props.shown = CODE.path;
  await nextTick();
  expect(show).toHaveBeenCalledTimes(2);
  expect(editor.decorations).toEqual(['2: Ada, yesterday']);
  props.blame = undefined;
  await nextTick();
  expect(editor.decorations).toEqual([]);
});

it('takes its action out of Monaco as it goes, which would keep the editor otherwise', async () => {
  const { editor } = await open([CODE], CODE.path);
  expect([...editor.actions]).toEqual(['insert-console-log']);
  unmountAll();
  expect(editor.disposed).toBe(true);
  expect([...editor.actions]).toEqual([]);
});
