// What the chat's popups and files do for someone using only the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import FileBlock from '#features/threads/fe/chat/FileBlock.vue';
import QuickPromptsPopup from '#features/threads/fe/chat/QuickPromptsPopup.vue';
import { announced, button, focused, mount, press, unmountAll } from '../../../_support/page.ts';

beforeEach(() => startFeTestRuntime({ settings: fakeSettings() }));

afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

it('puts a quick prompt in the chat when it is picked from the keyboard', async () => {
  const text = document.body.appendChild(document.createElement('textarea'));
  const pasted: string[] = [];
  // What a field that takes a paste itself answers with, as the app's own do
  text.addEventListener('apack:paste', (event) => {
    event.preventDefault();
    pasted.push((event as CustomEvent<{ text: string }>).detail.text);
  });
  const props = reactive({
    open: false,
    prompts: [{ id: 'p', text: 'Review this' }],
    save: vi.fn(),
    chatText: () => text,
    'onUpdate:open': (open: boolean) => {
      props.open = open;
    },
  });
  await mount(QuickPromptsPopup, props);
  button('Quick message').focus();
  await press('Enter');
  await vi.waitFor(() => expect(document.querySelector('[data-prompt-id="p"]')).not.toBeNull());

  document.querySelector<HTMLElement>('[data-prompt-id="p"]')!.focus();
  await press('Enter');
  expect(pasted).toEqual(['Review this']);
});

it('moves a prompt from its grip, and the focus stays there', async () => {
  const props = reactive({
    open: true,
    prompts: ['First', 'Second'].map((text) => ({ id: text, text })),
    save: async (prompts: { id: string; text: string }[]) => {
      props.prompts = prompts;
      return { status: 'saved' };
    },
  });
  await mount(QuickPromptsPopup, props);
  await vi.waitFor(() => button('Edit prompts'));
  button('Edit prompts').focus();
  await press('Enter');
  button('Move First').focus();
  await press('ArrowDown', { altKey: true });
  await nextTick();
  expect(props.prompts.map(({ text }) => text)).toEqual(['Second', 'First']);
  expect([focused(), announced()]).toEqual(['Move First', 'First, 2 of 2']);
});

it('moves a prompt twice in a row, and saves the order it shows', async () => {
  type Prompts = { id: string; text: string }[];
  const stored: { answer: () => void }[] = [];
  const props = reactive({
    open: false,
    prompts: ['One', 'Two', 'Three'].map((text) => ({ id: text, text })),
    'onUpdate:open': (open: boolean) => {
      props.open = open;
    },
    save: (prompts: Prompts) =>
      new Promise((resolve) => {
        stored.push({
          answer: () => {
            props.prompts = prompts;
            resolve({ status: 'saved' });
          },
        });
      }),
  });
  await mount(QuickPromptsPopup, props);
  button('Quick message').focus();
  await press('Enter');
  await vi.waitFor(() => button('Edit prompts'));
  button('Edit prompts').focus();
  await press('Enter');
  const shown = () => [...document.querySelectorAll('[aria-label^="Move "]')].map((grip) => grip.getAttribute('aria-label')!.slice(5));

  button('Move Three').focus();
  await press('ArrowUp', { altKey: true });
  await press('ArrowUp', { altKey: true });
  expect(shown()).toEqual(['Three', 'One', 'Two']);
  expect(stored, 'the second save waits for the first').toHaveLength(1);

  stored[0].answer();
  await vi.waitFor(() => expect(stored).toHaveLength(2));
  stored[1].answer();
  await vi.waitFor(() => expect(props.prompts.map(({ text }) => text)).toEqual(['Three', 'One', 'Two']));
  expect(shown()).toEqual(['Three', 'One', 'Two']);
});

it('shows a file in its folder by its name, and removes one without showing it', async () => {
  const shown: string[] = [];
  const removed = vi.fn();
  vi.stubGlobal('electronAPI', { shell: { showItemInFolder: (path: string) => shown.push(path) } });
  await mount(FileBlock, {
    file: { name: 'notes.md', path: '/work/notes.md', typeLabel: 'Markdown', isImage: false },
    removable: true,
    onRemove: removed,
  });

  button('notes.md').focus();
  await press('Enter');
  expect(shown).toEqual(['/work/notes.md']);
  button('Remove notes.md').focus();
  await press('Enter');
  expect(removed).toHaveBeenCalledOnce();
  expect(shown).toHaveLength(1);
});
