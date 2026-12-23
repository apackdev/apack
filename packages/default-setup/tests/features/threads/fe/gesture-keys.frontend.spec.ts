// What dragging, right-clicking and clicking with a key held do to threads, from the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import InlineTabBar from '#features/threads/fe/chat/inline-tab-bar.vue';
import QuickPromptsPopup from '#features/threads/fe/chat/QuickPromptsPopup.vue';
import Kanban from '#features/threads/fe/canvas/kanban.vue';
import ThreadList from '#features/threads/fe/canvas/list.vue';
import threadsState from '#features/threads/fe/state.ts';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import { announced, button, focused, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

let sys: ReturnType<typeof system>;
let threads: ReturnType<typeof start>;
let settings: ReturnType<typeof bindSettings>;
let asked: [name: string, args: unknown][];
let answer: () => void;
let pushThreads: (threads: { id: string; topic: string; status: string; timestamp: number }[]) => void;

const start = () => sys.start('default-setup/threads', threadsState);
const draw = (component: Parameters<typeof mount>[0], props = {}) => mount(component, props, (app) => provide(app, sys));

beforeEach(() => {
  // What a browser has and jsdom does not. The ids here need no escaping
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
  startFeTestRuntime();
  settings = bindSettings(fakeSettings());
  settings.activate();
  asked = [];
  sys = system({ side: 'window' });
  sys.attach({
    tell: () => {},
    ask: (_to, name, args, _progress, done) => {
      asked.push([name, args]);
      answer = () => done({ ok: true, value: null });
      return () => {};
    },
    follow: (_feature, view, _args, updated) => {
      if (view === 'list') pushThreads = (value) => updated({ ok: true, value });
      return { stop: () => {} };
    },
  });
  threads = start();
  sys.send(threads, { type: 'SURFACE_STARTED', ownsAppLayout: true } as never);
});

afterEach(() => {
  unmountAll();
  sys.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const thread = (topic: string, status = 'Backlog', timestamp = 0) => ({ id: `Thread-${topic}`, topic, status, timestamp });

it('moves a tab among the ones beside it and closes it, and the focus stays in the bar', async () => {
  sys.send(sys.child(threads, 'tabBar'), {
    type: 'RESTORE_TABS',
    activeTabId: 'Thread-One',
    tabGroups: [],
    tabs: ['One', 'Two', 'Three'].map((label) => ({ id: `Thread-${label}`, label, artifacts: [] })),
  });
  await draw(InlineTabBar, { visible: true });
  const names = () => [...document.querySelectorAll('[data-tab-name]')].map((name) => name.textContent);
  button('One').focus();

  await press('ArrowRight', { altKey: true });
  expect([names(), focused(), announced()]).toEqual([['Two', 'One', 'Three'], 'One', 'One, 2 of 3']);
  await press('Delete');
  expect([names(), focused()]).toEqual([['Two', 'Three'], 'Three']);
});

it.each([
  ['the main window, and has used the key', true, ['Thread-Two'], 1],
  ['a popout, which draws no chat and closes by that key', false, ['Thread-One', 'Thread-Two'], 0],
])('closes the tab that is up by its key in %s', (_window, ownsAppLayout, left, used) => {
  sys.send(threads, { type: 'SURFACE_STARTED', ownsAppLayout });
  sys.send(threads, {
    type: 'FEATURE_SETTINGS_UPDATED',
    settings: { chat: { modes: [], hotkeys: { closeTab: { key: 'w', modifiers: ['ctrl'] } } } },
  } as never);
  const tabBar = sys.child(threads, 'tabBar');
  const tabs = ['One', 'Two'].map((label) => ({ id: `Thread-${label}`, label, artifacts: [] }));
  sys.send(tabBar, { type: 'RESTORE_TABS', activeTabId: 'Thread-One', tabGroups: [], tabs });

  const preventDefault = vi.fn();
  sys.send(threads, { type: 'HOTKEY_PRESSED', key: 'w', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault });
  expect(sys.read(tabBar)!.data.tabs.map(({ id }) => id)).toEqual(left);
  expect(preventDefault).toHaveBeenCalledTimes(used);
});

it('selects several threads from their names, and puts them under another from its menu', async () => {
  pushThreads([thread('One', 'Backlog', 3), thread('Two', 'Backlog', 2), thread('Three', 'Backlog', 1)]);
  await draw(ThreadList);
  button('One').focus();
  await press('Enter', { metaKey: true });
  button('Two').focus();
  await press('Enter', { shiftKey: true });
  expect(announced()).toBe('2 selected');

  button('Three').focus();
  await pressMenuKey();
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  const adopt = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === 'Move 2 Selected Under This',
  )!;
  adopt.focus();
  await press('Enter');
  expect(asked.at(-1)).toEqual(['SET_THREAD_PARENT', { childIds: ['Thread-One', 'Thread-Two'], parentId: 'Thread-Three' }]);
});

it('moves a card to the column beside its own, with the focus on it', async () => {
  pushThreads([thread('One'), thread('Two')]);
  await draw(Kanban);
  button('One').focus();

  await press('ArrowRight', { altKey: true });
  expect(asked.at(-1)).toEqual(['UPDATE_THREAD_STATUS', { threadId: 'Thread-One', status: 'In Progress' }]);
  answer();
  pushThreads([thread('One', 'In Progress'), thread('Two')]);
  await vi.waitFor(() => expect(announced()).toBe('One, In Progress'));
  expect([focused(), document.activeElement?.closest('section')?.textContent]).toEqual(['One', expect.stringContaining('In Progress')]);
});

it('moves a quick prompt from its grip', async () => {
  const props = reactive({
    open: true,
    prompts: ['First', 'Second'].map((text) => ({ id: text, text })),
    save: async (prompts: { id: string; text: string }[]) => {
      props.prompts = prompts;
      return { status: 'saved' };
    },
  });
  await draw(QuickPromptsPopup, props);
  await vi.waitFor(() => button('Edit prompts'));
  button('Edit prompts').focus();
  await press('Enter');
  button('Move First').focus();
  await press('ArrowDown', { altKey: true });
  await nextTick();
  expect(props.prompts.map(({ text }) => text)).toEqual(['Second', 'First']);
  expect([focused(), announced()]).toEqual(['Move First', 'First, 2 of 2']);
});
