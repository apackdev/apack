// @vitest-environment jsdom
// The kit's two code editors over a stand-in for Monaco (`_support/monaco.ts`)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import CodeEditor from '../../src/design/CodeEditor.vue';
import DiffEditor from '../../src/design/DiffEditor.vue';
import { scriptScopePath } from '../../src/monaco/script-paths.ts';
import { fakeMonaco } from '../_support/monaco.ts';

const load = vi.hoisted(() => ({ monaco: vi.fn<() => Promise<unknown>>() }));
vi.mock('../../src/monaco/load.ts', () => ({ loadMonaco: load.monaco }));

let fake: ReturnType<typeof fakeMonaco>;
beforeEach(() => {
  fake = fakeMonaco();
  load.monaco.mockReset().mockImplementation(async () => fake.monaco);
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Draws an editor and waits for Monaco. `props` can be changed afterwards. */
async function open(component: typeof CodeEditor | typeof DiffEditor, given: Record<string, unknown>) {
  const props = reactive(given);
  await mount(component, props);
  await vi.waitFor(() => expect(fake.editors).toHaveLength(1));
  await nextTick();
  return { props, editor: fake.editors[0], field: fake.editors[0].field };
}

describe('CodeEditor', () => {
  it('tells what is typed, shows what it is given, and takes its text with it when it goes', async () => {
    const typed: string[] = [];
    const { props, editor } = await open(CodeEditor, {
      'value': 'one',
      'language': 'json',
      'onUpdate:value': (text: string) => typed.push(text),
    });
    const [model] = fake.models;
    expect(model.language).toBe('json');
    model.type('!');
    expect(typed).toEqual(['one!']);

    Object.assign(props, { value: 'two', language: 'html' });
    await nextTick();
    expect(model.getValue()).toBe('two');
    expect(model.language).toBe('html');
    expect(typed).toEqual(['one!']);

    unmountAll();
    expect(editor.disposed).toBe(true);
    expect(model.disposed).toBe(true);
  });

  it('can be made readonly and back', async () => {
    const { props, field } = await open(CodeEditor, { value: 'one', readonly: true });
    expect(field.readOnly).toBe(true);
    props.readonly = false;
    await nextTick();
    expect(field.readOnly).toBe(false);
  });

  it('gives a script what it may name, and lets it go with the script', async () => {
    const { props } = await open(CodeEditor, { value: 'item', libs: { scope: 'declare const item: string;' } });
    const [model] = fake.models;
    const scope = () => fake.libs.get(scriptScopePath(model.uri.toString()));
    expect(model.language).toBe('typescript');
    expect(scope()).toBe('declare const item: string;');
    props.libs = { scope: 'declare const item: number;' };
    await nextTick();
    expect(scope()).toBe('declare const item: number;');
    unmountAll();
    expect(fake.libs.size).toBe(0);
  });

  it('takes the save key only for a caller that saves', async () => {
    const onPage = vi.fn();
    document.addEventListener('keydown', onPage);
    const save = vi.fn();
    const { props, field } = await open(CodeEditor, { value: 'one', onSave: save });
    field.focus();
    expect(await press('s', { ctrlKey: true })).toBe(false);
    expect(save).toHaveBeenCalledOnce();
    expect(onPage).not.toHaveBeenCalled();

    props.onSave = undefined;
    await nextTick();
    expect(await press('s', { ctrlKey: true })).toBe(true);
    expect(onPage).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', onPage);
  });

  it('says when the focus leaves it', async () => {
    const blur = vi.fn();
    const { field } = await open(CodeEditor, { value: 'one', onBlur: blur });
    field.focus();
    field.blur();
    expect(blur).toHaveBeenCalledOnce();
  });
});

describe('DiffEditor', () => {
  it('shows two texts, of which the second can be typed in', async () => {
    const typed: string[] = [];
    const { props, editor } = await open(DiffEditor, {
      'original': 'one',
      'modified': 'two',
      'onUpdate:modified': (text: string) => typed.push(text),
    });
    const [original, modified] = fake.models;
    expect(editor.options.renderSideBySide).toBe(true);
    modified.type('!');
    expect(typed).toEqual(['two!']);

    Object.assign(props, { original: 'three', modified: 'four', language: 'json', inline: true });
    await nextTick();
    expect([original.getValue(), modified.getValue()]).toEqual(['three', 'four']);
    expect([original.language, modified.language]).toEqual(['json', 'json']);
    expect(editor.options.renderSideBySide).toBe(false);
    expect(typed).toEqual(['two!']);

    unmountAll();
    expect(editor.disposed).toBe(true);
    expect(fake.models.filter((model) => !model.disposed)).toEqual([]);
  });
});

describe('the two sides of a diff', () => {
  const said = ({ sides }: Awaited<ReturnType<typeof open>>['editor']) =>
    [sides.original, sides.modified].map(({ options }) => [options.ariaLabel, options.tabIndex]);

  it('keep their names, which Monaco drops with every change that does not say them', async () => {
    const { props, editor } = await open(DiffEditor, { original: 'one', modified: 'two', readonly: true, label: 'Changes to a.txt' });
    const named = [
      ['Changes to a.txt: before', 0],
      ['Changes to a.txt', 0],
    ];
    expect(said(editor)).toEqual(named);
    for (const side of Object.values(editor.sides)) side.updateOptions({ ariaLabel: '' });
    expect(said(editor)).toEqual(named);
    Object.assign(props, { label: 'Changes to b.txt' });
    await nextTick();
    expect(said(editor).map(([name]) => name)).toEqual(['Changes to b.txt: before', 'Changes to b.txt']);
  });

  it('are passed by Tab where one has no place, as the first has in one column', async () => {
    const { editor } = await open(DiffEditor, { original: 'one', modified: 'two' });
    editor.sides.original.layOut(0);
    expect(said(editor).map(([, stop]) => stop)).toEqual([-1, 0]);
    editor.sides.original.layOut(200);
    expect(said(editor).map(([, stop]) => stop)).toEqual([0, 0]);
  });
});

describe('while Monaco is not there', () => {
  it('says why it failed in the place of the editor, and offers the window loaded again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal('electronAPI', { apiStatus: { reload } });
    load.monaco.mockRejectedValueOnce(new Error('no such file'));
    await mount(CodeEditor, { value: 'one' });
    await vi.waitFor(() => expect(byRole('alert', "Couldn't load the editor: no such fileReload window")).toBeDefined());
    expect(fake.editors).toEqual([]);

    byRole('button', 'Reload window').click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('makes no editor for a component that went in the meantime', async () => {
    let arrive = () => {};
    load.monaco.mockImplementation(() => new Promise((resolve) => (arrive = () => resolve(fake.monaco))));
    await mount(CodeEditor, { value: 'one' });
    unmountAll();
    arrive();
    await nextTick();
    expect(fake.models).toEqual([]);
  });
});

// Leaving the text without a mouse: a key Monaco uses is prevented and goes no further, Escape among them while a
// suggestion is open
describe('Tab', () => {
  /** Whether Tab is left for the browser to move the focus with */
  const tabLeaves = () => press('Tab');

  it('indents, and leaves when it follows Escape', async () => {
    const { field } = await open(CodeEditor, { value: 'one' });
    field.focus();
    expect(await tabLeaves()).toBe(false);

    await press('Escape');
    await press('Shift');
    expect(await tabLeaves()).toBe(true);
    // Back in the text, Tab indents again
    expect(await tabLeaves()).toBe(false);
  });

  it('stays when something else came after Escape', async () => {
    const { field } = await open(CodeEditor, { value: 'one' });
    field.focus();
    await press('Escape');
    await press('a');
    expect(await tabLeaves()).toBe(false);

    await press('Escape');
    field.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(await tabLeaves()).toBe(false);
  });

  it('stays when Escape closed a suggestion', async () => {
    const { editor, field } = await open(CodeEditor, { value: 'one' });
    field.focus();
    editor.suggesting = true;
    await press('Escape');
    expect(await tabLeaves()).toBe(false);
  });

  it('is explained where the text can be typed in', async () => {
    const { props, field } = await open(CodeEditor, { value: 'one', label: 'Function' });
    expect(field.ariaLabel).toBe('Function. Press Escape, then Tab to leave the editor');
    props.readonly = true;
    await nextTick();
    expect(field.ariaLabel).toBe('Function');
  });
});
