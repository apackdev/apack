// @vitest-environment jsdom
// What the keyboard and a screen reader get from an editor: a name, and a way out of text that keeps Tab for itself
import * as fs from 'node:fs';
import * as path from 'node:path';
import postcss, { type Rule } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, ref, watch } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { Selection } from '@tiptap/pm/state';
import { byRole, mount, press, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { primaryModifierIsMeta } from '@apackdev/sdk/utils/pure';
import ConversationViewer from '../../../src/components/tiptap/ConversationViewer.vue';
import TiptapEditor from '../../../src/components/tiptap/TiptapEditor.vue';

beforeEach(() => {
  startFeTestRuntime({ packs: { textEditor: () => [], onChanged: () => () => {} } as never });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

async function textIn(root: HTMLElement): Promise<HTMLElement> {
  for (let i = 0; i < 5; i++) await nextTick();
  return root.querySelector<HTMLElement>('.ProseMirror')!;
}
const textOf = async (props: Record<string, unknown>) => textIn(await mount(TiptapEditor, props));

it('is named by its label, and by its placeholder where it has none', async () => {
  const labelled = await textOf({ mode: 'editor', label: 'Instructions', placeholder: 'Enter instructions' });
  expect([labelled.getAttribute('role'), labelled.getAttribute('aria-label')]).toEqual(['textbox', 'Instructions']);
  const plain = await textOf({ mode: 'editor', placeholder: 'Enter instructions' });
  expect(plain.getAttribute('aria-label')).toBe('Enter instructions');
});

it('is no text field where the text is only shown', async () => {
  const shown = await textOf({ mode: 'viewer', modelValue: 'Hello' });
  expect(shown.textContent).toBe('Hello');
  expect(shown.getAttribute('role')).toBe('none');

  const conversation = await textIn(
    await mount(
      ConversationViewer,
      { messages: [{ id: 'a', text: 'Hi' }] },
      { default: ({ content }: { content: object }) => h('section', [h(content)]) },
    ),
  );
  expect(conversation.textContent).toBe('Hi');
  expect(conversation.getAttribute('role')).toBe('none');
});

it('takes the keys before the next frame, at its start, at its end or where its cursor is', async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const component = ref<InstanceType<typeof TiptapEditor>>();
  const text = await textOf({ ref: component, mode: 'editor', modelValue: 'Hello' });
  const cursor = () => component.value!.editor!.state.selection.from;
  for (const [at, place] of [
    ['end', 6],
    [undefined, 6],
    ['start', 1],
  ] as const) {
    text.blur();
    await component.value!.focus(at);
    expect([document.activeElement === text, cursor()], at).toEqual([true, place]);
  }
});

it('leaves the cursor where it was put before the text was ready', async () => {
  const component = ref<InstanceType<typeof TiptapEditor>>();
  await textOf({ ref: component, mode: 'editor', modelValue: 'Hello' });
  const { editor } = component.value!;
  const ready = new Promise((resolve) => {
    editor!.on('create', resolve);
  });
  editor!.commands.setTextSelection(3);
  await ready;
  expect(editor!.state.selection.from).toBe(3);
});

it('keeps Tab for the text, and lets it leave right after Escape', async () => {
  const text = await textOf({ mode: 'editor', modelValue: 'Hello' });
  text.focus();
  expect(document.activeElement).toBe(text);

  // `press` answers whether the browser would still move the focus
  expect(await press('Tab')).toBe(false);
  await press('Escape');
  expect(await press('Tab')).toBe(true);
  // Only the Tab that follows an Escape: back in the text it indents again
  expect(await press('Tab')).toBe(false);
  await press('Escape');
  await press('ArrowDown');
  expect(await press('Tab')).toBe(false);
});

it('pauses on an Escape that has nothing else to do: not the one that lets Tab leave, and not a later one after a key', async () => {
  const paused = vi.fn();
  const text = await textOf({ mode: 'editor', modelValue: 'Hello', pauseAvailable: true, onPause: paused });
  text.focus();

  await press('Escape');
  expect(await press('Tab')).toBe(true);
  await press('Escape');
  await press('ArrowDown');
  await press('Escape');
  expect(paused).not.toHaveBeenCalled();

  await press('Escape');
  expect(paused).toHaveBeenCalledOnce();
});

describe('the box of a task', () => {
  const TASKS = '- [ ] Read it\n- [ ] Change it\n  - [ ] With a spec';
  const box = (name: string) => byRole('checkbox', name) as HTMLInputElement;

  it('lets Tab go on from it, and keeps the focus when it is ticked with the keys', async () => {
    const told = vi.fn<(text: string) => void>();
    const text = await textOf({ mode: 'editor', modelValue: TASKS, 'onUpdate:modelValue': told });
    const { editor } = text as unknown as { editor: Editor };
    // Where Tab in the text puts a task under the one before it
    editor.state.doc.descendants((node, at) => {
      if (node.text === 'Change it') editor.commands.setTextSelection(at + 1);
    });
    box('Change it').focus();
    expect(await press('Tab')).toBe(true);
    expect(await press('Tab', { shiftKey: true })).toBe(true);
    expect(told).not.toHaveBeenCalled();

    box('Change it').click();
    expect(told).toHaveBeenCalledOnce();
    expect(told.mock.calls[0][0].match(/\[.\] \w+/g)).toEqual(['[ ] Read', '[x] Change', '[ ] With']);
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(box('Change it'));
  });

  it('leaves the focus in the text when it is ticked with the mouse, where that can be undone', async () => {
    const text = await textOf({ mode: 'editor', modelValue: TASKS });
    box('Read it').click();
    await vi.waitFor(() => expect(document.activeElement).toBe(text));
    expect(box('Read it').checked).toBe(true);
    (text as unknown as { editor: Editor }).editor.commands.undo();
    expect(box('Read it').checked).toBe(false);
  });

  it('is only shown where the text is only read', async () => {
    await textOf({ mode: 'viewer', modelValue: TASKS });
    expect(box('With a spec').disabled).toBe(true);
  });
});

describe('a letter pressed with ⌘, or with Ctrl off a Mac', () => {
  const PAGE = { mode: 'editor' };
  const MESSAGE = { mode: 'input', variant: 'chat' };

  /** Writes a text and selects it. Answers what comes of a letter: whether the editor took it, and whether the text has `mark` then */
  async function selected(kind: Record<string, unknown>, mark: string) {
    const text = await textOf({ ...kind, modelValue: 'Hello' });
    const { editor } = text as unknown as { editor: Editor };
    editor.commands.selectAll();
    return (key: string, shiftKey = false) => {
      const held = primaryModifierIsMeta() ? { metaKey: true } : { ctrlKey: true };
      const keyCode = key.toUpperCase().charCodeAt(0);
      const event = new KeyboardEvent('keydown', { key, keyCode, shiftKey, ...held, bubbles: true, cancelable: true });
      text.dispatchEvent(event);
      return { isTaken: event.defaultPrevented, isMarked: editor.isActive(mark) };
    };
  }

  it.each([
    ['a page', PAGE],
    ['a message', MESSAGE],
  ])('underlines the text of %s with U, and is left to the window with Shift', async (_kind, kind) => {
    const pressed = await selected(kind, 'underline');
    expect(pressed('U', true)).toEqual({ isTaken: false, isMarked: false });
    expect(pressed('u')).toEqual({ isTaken: true, isMarked: true });
    // Caps Lock is on
    expect(pressed('U')).toEqual({ isTaken: true, isMarked: false });
  });

  it('makes code of a page’s text with E, which a message leaves to the window', async () => {
    expect((await selected(PAGE, 'code'))('e')).toEqual({ isTaken: true, isMarked: true });
    expect((await selected(MESSAGE, 'code'))('e')).toEqual({ isTaken: false, isMarked: false });
  });
});

describe('what a text is for', () => {
  /** What the style sheet draws before an element, by its rules in their order: jsdom works out nothing it draws itself */
  const drawnBefore: { selector: string; content: string }[] = [];
  postcss
    .parse(fs.readFileSync(path.join(import.meta.dirname, '../../../src/components/tiptap/tiptap-theme.css')))
    .walkDecls('content', (content) => {
      const { selector } = content.parent as Rule;
      if (selector.endsWith('::before')) drawnBefore.push({ selector: selector.replace('::before', ''), content: content.value });
    });

  /** An empty text, and what each of its lines says while nothing is in it */
  async function emptyText() {
    const text = await textOf({ mode: 'editor', placeholder: 'Write a note' });
    const hintOf = (line: Element) => {
      const drawn = drawnBefore.findLast(({ selector }) => line.matches(selector))?.content;
      return drawn === 'attr(data-placeholder)' ? line.getAttribute('data-placeholder') : '';
    };
    return { editor: (text as unknown as { editor: Editor }).editor, hints: () => [...text.children].map(hintOf) };
  }

  it('is said while it is empty, and again once what was typed is taken out', async () => {
    const { editor, hints } = await emptyText();
    expect(hints()).toEqual(['Write a note']);
    editor.commands.insertContent('Hello');
    expect(hints()).toEqual(['']);
    editor.commands.clearContent();
    expect(hints()).toEqual(['Write a note']);
  });

  it('is not said in an empty line of a longer text', async () => {
    const { editor, hints } = await emptyText();
    editor.commands.splitBlock();
    expect(hints()).toEqual(['', '']);
    editor.commands.setTextSelection(1);
    expect(hints()).toEqual(['', '']);
  });
});

describe('what an editor says was changed', () => {
  // Each is written another way by the editor, or gets a last line of its own after it
  const SPELLED_OTHERWISE = [
    '# Title\n\ntext\n',
    '* one\n* two\n',
    'Title\n===\n\ntext',
    '1) one\n',
    '| a |\n|---|\n| 1 |\n',
    '```js\nx\n```\n',
    '> said\n',
    '***\n',
    '',
  ];

  /** An editor over a text its holder keeps as it is told to, and what it was told */
  async function held(text: string) {
    const value = ref(text);
    const told: string[] = [];
    let instance: { editor: Editor } | undefined;
    const Holder = () =>
      h(TiptapEditor, {
        ref: (each: unknown) => {
          instance = each as { editor: Editor } | undefined;
        },
        mode: 'editor',
        modelValue: value.value,
        'onUpdate:modelValue': (text: string) => {
          told.push(text);
          value.value = text;
        },
      } as never);
    await mount(Holder, {});
    // It takes in its text a moment after it is there
    await vi.waitFor(() => expect(instance?.editor?.isInitialized).toBe(true));
    return { value, told, editor: instance!.editor };
  }

  it.each(SPELLED_OTHERWISE)('is nothing until something is, for %j', async (text) => {
    const { told, editor } = await held(text);
    editor.view.dispatch(editor.state.tr.setSelection(Selection.atEnd(editor.state.doc)));

    expect(told).toEqual([]);
  });

  it.each(SPELLED_OTHERWISE)('is nothing when something reaches it before it says that it is there, for %j', async (text) => {
    const told: string[] = [];
    let editor: Editor | undefined;
    const toEditor = (each: unknown) => {
      watch(
        () => (each as { editor?: Editor } | null)?.editor,
        (made) => {
          if (!made || editor) return;
          editor = made;
          expect(made.isInitialized).toBe(false);
          made.view.dispatch(made.state.tr.setSelection(Selection.atEnd(made.state.doc)));
        },
        { immediate: true, flush: 'sync' },
      );
    };
    const Holder = () =>
      h(TiptapEditor, {
        ref: toEditor,
        mode: 'editor',
        modelValue: text,
        'onUpdate:modelValue': (text: string) => told.push(text),
      } as never);
    await mount(Holder, {});
    await vi.waitFor(() => expect(editor?.isInitialized).toBe(true));

    expect(told).toEqual([]);
  });

  it.each(SPELLED_OTHERWISE)('is the first thing typed, and nothing once that is undone, for %j', async (text) => {
    const { told, editor } = await held(text);

    editor.commands.insertContentAt(editor.state.doc.content.size, 'typed');
    expect(told).toEqual([expect.stringContaining('typed')]);
    await nextTick();

    editor.commands.undo();
    expect(told.at(-1)).toBe(text);
  });

  it('is only the block that was edited, in a text spelled otherwise', async () => {
    const text = '* one\n* two\n\nHard\nwrapped\n\n<!-- a note -->\n\nlast\n';
    const { told, editor } = await held(text);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' line');
    expect(told).toEqual([text.replace('last', 'last line')]);
  });

  it.each([
    ['close together', '- [ ] one\n- [ ] two\n  - [x] three\n- [ ] four'],
    ['apart', '- [ ] one\n\n- [ ] two\n\n- [ ] four'],
  ])('is only the task that was ticked, in a list of tasks written %s', async (_how, text) => {
    const { told } = await held(text);
    byRole('checkbox', 'two').click();
    expect(told).toEqual([text.replace('[ ] two', '[x] two')]);
  });

  it('is nothing of the empty lines at the end, one of which it keeps there itself', async () => {
    const { told, editor } = await held('one');
    editor.commands.insertContentAt(editor.state.doc.content.size, '- two');
    expect(editor.state.doc.lastChild!.childCount).toBe(0);
    expect(told.at(-1)).toBe('one\n\n- two');
    editor.commands.clearContent();
    expect(told.at(-1)).toBe('');
  });

  it('is told of text it was given later as of the first', async () => {
    const { value, told, editor } = await held('one');
    value.value = '* two\n';
    await nextTick();
    expect(told).toEqual([]);

    editor.commands.insertContentAt(editor.state.doc.content.size, 'typed');
    expect(told).toEqual([expect.stringContaining('typed')]);
  });

  describe('while the text changes elsewhere', () => {
    /** What is before and after the cursor in its line */
    const cursor = ({ state: { selection } }: Editor) => {
      const { parent, parentOffset } = selection.$from;
      return `${parent.textContent.slice(0, parentOffset)}|${parent.textContent.slice(parentOffset)}`;
    };

    it('leaves the cursor where it is, and only the own typing to undo', async () => {
      const { value, told, editor } = await held('one\n\ntwo\n\nthree');
      editor.commands.setTextSelection(editor.state.doc.content.size - 3);
      editor.commands.insertContent('X');
      expect(cursor(editor)).toBe('thrX|ee');
      await nextTick();

      value.value = 'ONE, and more\n\n* list\n\ntwo\n\nthrXee';
      await nextTick();
      expect([cursor(editor), editor.state.doc.childCount]).toEqual(['thrX|ee', 4]);
      expect(told).toHaveLength(1);
      editor.commands.undo();
      expect(told.at(-1)).toBe('ONE, and more\n\n* list\n\ntwo\n\nthree');
    });

    it('shows a text that was typed on the way to another, when that is what it is again', async () => {
      const { value, editor } = await held('one');
      for (const letter of ['a', 'b']) editor.commands.insertContentAt(editor.state.doc.content.size - 1, letter);
      await nextTick();
      value.value = 'onea';
      await nextTick();
      expect(editor.state.doc.textContent).toBe('onea');
    });

    it('leaves the cursor in an empty last line', async () => {
      const { value, editor } = await held('one');
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.splitBlock();
      for (const text of ['one more', 'one more\n\ntwo', 'two']) {
        value.value = text;
        await nextTick();
        expect([cursor(editor), editor.state.selection.$from.after()], text).toEqual(['|', editor.state.doc.content.size]);
        expect(editor.state.doc.childCount).toBe(text.split('\n\n').length + 1);
      }
    });
  });
});
