// What the chat's lists and popups do for someone using only the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import FileBlock from '#features/threads/fe/chat/FileBlock.vue';
import QuickPromptsPopup from '#features/threads/fe/chat/QuickPromptsPopup.vue';
import RecentThreads from '#features/threads/fe/chat/recent-threads.vue';
import MessageList from '#features/threads/fe/canvas/components/message-list.vue';
import threadsState from '#features/threads/fe/state.ts';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

let sys: ReturnType<typeof system>;
let settings: ReturnType<typeof bindSettings>;

beforeEach(() => {
  startFeTestRuntime();
  settings = bindSettings(fakeSettings());
  settings.activate();
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
});

afterEach(() => {
  unmountAll();
  sys.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const threads = ['One', 'Two', 'Three'].map((topic) => ({ id: `Thread-${topic}`, topic, timestamp: 0 }));

async function recentThreads() {
  const opened: string[] = [];
  const detailed: string[] = [];
  await mount(
    RecentThreads,
    {
      recentThreads: threads,
      currentThread: { id: 'Thread-Two', topic: 'Two' },
      onOpenThreadChat: (id: string) => opened.push(id),
      onViewThread: (id: string) => detailed.push(id),
    },
    (app) => provide(app, sys),
  );
  const toggle = button('Recent\u00a0Threads');
  toggle.focus();
  await press('Enter');
  return { toggle, opened, detailed };
}

it('walks the recent threads with the arrows, past the one that is open, and opens the one it is on', async () => {
  const { toggle, opened } = await recentThreads();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');

  await press('ArrowDown');
  expect(document.activeElement).toBe(button('One'));
  await press('ArrowDown');
  expect(document.activeElement).toBe(button('Three'));
  await press('Enter');
  expect(opened).toEqual(['Thread-Three']);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('goes on from the row that has the focus, wherever the arrows left the highlight', async () => {
  await recentThreads();
  await press('ArrowDown');
  await press('ArrowDown');
  button('One').focus();
  await press('ArrowDown');
  expect(document.activeElement).toBe(button('Three'));
});

it('focuses the thread it highlights once the list has another order', async () => {
  const props = reactive({ recentThreads: threads, currentThread: { id: 'Thread-Two', topic: 'Two' } });
  await mount(RecentThreads, props, (app) => provide(app, sys));
  button('Recent\u00a0Threads').focus();
  await press('Enter');
  props.recentThreads = [{ id: 'Thread-New', topic: 'New', timestamp: 0 }, threads[2]!, threads[0]!, threads[1]!];
  await nextTick();

  for (const topic of ['New', 'Three', 'One']) {
    await press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe(topic);
  }
});

it("presses a row's own button on Enter, and not the row that was highlighted before it", async () => {
  const { opened, detailed } = await recentThreads();
  await press('ArrowDown');
  const details = [...document.querySelectorAll<HTMLElement>('[title="Open thread details"]')];
  details[2]!.focus();
  await press('Enter');
  expect([opened, detailed]).toEqual([[], ['Thread-Three']]);
});

it('gives the focus back to what had it when Escape closes the list: its button, or the text its shortcut was pressed in', async () => {
  const { toggle } = await recentThreads();
  await press('ArrowDown');
  await press('Escape');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);

  const elsewhere = document.body.appendChild(document.createElement('button'));
  elsewhere.focus();
  await press(' ', { ctrlKey: true });
  await press('ArrowDown');
  expect(document.activeElement).toBe(button('One'));
  await press('Escape');
  expect(document.activeElement).toBe(elsewhere);

  await press(' ', { ctrlKey: true });
  await press('Escape');
  expect(document.activeElement).toBe(elsewhere);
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

it('opens a message whole and shuts it again with one button', async () => {
  await mount(MessageList, { isMessagesOpen: true, messages: [{ sender: 'user', text: 'Hello' }] });
  await nextTick();
  const toggle = button('Show the whole message');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.focus();
  await press('Enter');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await press('Enter');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});
