// @vitest-environment jsdom
// What the keyboard and a screen reader get from an editor: a name, and a way out of text that keeps Tab for itself
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, ref } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { Selection } from '@tiptap/pm/state';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import ConversationViewer from '../../../src/components/tiptap/ConversationViewer.vue';
import TiptapEditor from '../../../src/components/tiptap/TiptapEditor.vue';
import { mount, press, unmountAll } from '../../_support/mount.ts';

beforeEach(() => {
  startFeTestRuntime({ packs: { textEditor: () => [], onChanged: () => () => {} } as never });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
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
