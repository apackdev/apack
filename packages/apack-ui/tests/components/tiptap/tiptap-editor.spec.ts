// @vitest-environment jsdom
// What the keyboard and a screen reader get from an editor: a name, and a way out of text that keeps Tab for itself
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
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
