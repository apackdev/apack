// @vitest-environment jsdom
// An editor drawn before every pack has loaded is made again as their extensions arrive, with the user already in it
import { afterEach, expect, it } from 'vitest';
import { Extension, Node } from '@tiptap/core';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import type { TextEditorExtensionsBinding } from '@apackdev/sdk/fe';
import TiptapEditor from '../../../src/components/tiptap/TiptapEditor.vue';

// jsdom lays nothing out, so a range of it has no box for the editor's bubble menu to be put by
Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.replaceChildren();
  stopFeTestRuntime();
});

/** Lets everything already under way finish without a turn of the event loop, in which a key could be pressed */
async function settle() {
  for (let i = 0; i < 10; i++) await nextTick();
}

const contribution = (packId: string, extensions: TextEditorExtensionsBinding['binding']['extensions']): TextEditorExtensionsBinding => ({
  packId,
  groupId: 'text',
  binding: { extensions },
});
const pack = (name: string) => contribution(name, { [name]: Extension.create({ name }) });

async function fixture(initial: TextEditorExtensionsBinding[] = []) {
  let groups = initial;
  const listeners = new Set<() => void>();
  startFeTestRuntime({
    packs: {
      textEditor: () => groups,
      onChanged(callback: () => void) {
        listeners.add(callback);
        return () => {
          listeners.delete(callback);
        };
      },
    } as never,
  });
  const text = ref('one two');
  const component = ref<InstanceType<typeof TiptapEditor>>();
  const elsewhere = document.createElement('input');
  const root = document.createElement('div');
  document.body.append(elsewhere, root);
  app = createApp({ render: () => h(TiptapEditor, { ref: component, mode: 'editor', modelValue: text.value }) });
  app.mount(root);
  await settle();
  return {
    text,
    elsewhere,
    editor: () => component.value!.editor!,
    drawn: () => root.querySelector('.ProseMirror'),
    /** The packs that have loaded by now are these */
    load(...next: TextEditorExtensionsBinding[]) {
      groups = next;
      for (const listener of listeners) listener();
    },
  };
}

it('keeps the cursor where it was when a pack loads', async () => {
  const f = await fixture();
  const first = f.drawn();
  f.editor().view.focus();
  f.editor().commands.setTextSelection({ from: 2, to: 4 });

  f.load(pack('late'));
  await settle();

  expect(f.drawn()).not.toBe(first);
  expect(document.activeElement).toBe(f.drawn());
  expect(f.editor().state.selection).toMatchObject({ from: 2, to: 4 });
});

it('keeps it when another pack loads before the first is done', async () => {
  const f = await fixture();
  f.editor().view.focus();

  for (let ticks = 0; ticks < 10; ticks++) {
    f.load(pack(`late-${ticks}`));
    for (let i = 0; i < ticks; i++) await nextTick();
  }
  await settle();

  expect(f.editor().extensionManager.extensions.some(({ name }) => name === 'late-9')).toBe(true);
  expect(document.activeElement).toBe(f.drawn());
});

it('keeps it when the text is replaced while a pack loads', async () => {
  const f = await fixture();
  f.editor().view.focus();

  f.load(pack('late'));
  f.text.value = 'three';
  await settle();

  expect(f.drawn()?.textContent).toBe('three');
  expect(document.activeElement).toBe(f.drawn());
});

it('leaves the focus where the user took it while the editor could not be shown', async () => {
  const stamp = contribution('stamps', { stamp: Node.create({ name: 'stamp', group: 'block', atom: true, renderHTML: () => ['hr'] }) });
  const f = await fixture([stamp]);
  f.editor().commands.setContent({ type: 'doc', content: [{ type: 'stamp' }, { type: 'paragraph' }] });
  f.editor().view.focus();

  f.load();
  await settle();
  expect(f.drawn()).toBeNull();
  f.elsewhere.focus();
  f.load(stamp);
  await settle();

  expect(f.drawn()).not.toBeNull();
  expect(document.activeElement).toBe(f.elsewhere);
});

it('takes it back once it can be shown again, if the user went nowhere else', async () => {
  const stamp = contribution('stamps', { stamp: Node.create({ name: 'stamp', group: 'block', atom: true, renderHTML: () => ['hr'] }) });
  const f = await fixture([stamp]);
  f.editor().commands.setContent({ type: 'doc', content: [{ type: 'stamp' }, { type: 'paragraph' }] });
  f.editor().view.focus();

  f.load();
  await settle();
  expect(document.activeElement).toBe(document.body);
  f.load(stamp);
  await settle();

  expect(document.activeElement).toBe(f.drawn());
});
