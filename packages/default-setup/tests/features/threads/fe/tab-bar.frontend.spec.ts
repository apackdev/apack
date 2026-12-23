import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { system } from '@apackdev/state';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import TabBar from '#features/threads/fe/canvas/agent/tabs/tab-bar.vue';
import TabItem from '#features/threads/fe/canvas/agent/tabs/tab-item.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide } from '#generated/fe.ts';
import type { Tab } from '../../../../src/features/threads/be/types.ts';
import { button, input, mount, press, unmountAll } from '../../../_support/page.ts';

let sys: ReturnType<typeof system>;

beforeEach(() => {
  startFeTestRuntime();
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
});

afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
});

const group = { id: 'g', name: 'Reviews', color: 'green' as const, isCollapsed: false, order: 0 };
const bar = (tabs: Omit<Tab, 'artifacts'>[]) =>
  mount(TabBar, { tabs: tabs.map((tab) => ({ ...tab, artifacts: [] })), activeTabId: 'a', tabGroups: [group] }, (app) => provide(app, sys));
const rowOf = (id: string) => document.querySelector(`[data-tab-id="${id}"]`)?.closest('[data-container]')?.getAttribute('data-container');

it('shows a thread in its group', async () => {
  await bar([
    { id: 'a', label: 'One', groupId: 'g' },
    { id: 'b', label: 'Two' },
  ]);
  await nextTick();
  expect(document.querySelector('[data-tab-id="a"]')?.getAttribute('data-group-id')).toBe('g');
  expect([rowOf('a'), rowOf('b')]).toEqual(['main', 'main']);
});

it('keeps a thread pinned out of its group in the pinned row', async () => {
  await bar([
    { id: 'a', label: 'One', groupId: 'g', pinned: true },
    { id: 'b', label: 'Two' },
  ]);
  await nextTick();
  expect([rowOf('a'), rowOf('b')]).toEqual(['pinned', 'main']);
});

it('answers the keyboard: a tab by its thread, and what is done with it by buttons that name it', async () => {
  const asked: string[] = [];
  const on = (what: string) => () => {
    asked.push(what);
  };
  const tab = { id: 'b', label: 'Two', artifacts: [] };
  await mount(
    TabItem,
    { tab, isActive: false, isPinned: false, tabGroups: [group], onSelect: on('select'), onClose: on('close'), onPinThread: on('pin') },
    (app) => provide(app, sys),
  );

  button('Two').focus();
  await press('Enter');
  expect(asked).toEqual(['select']);
  button('Close Two').focus();
  await press('Enter');
  button('Pin Two').focus();
  await press(' ');
  expect(asked).toEqual(['select', 'close', 'pin']);
});

it('goes on from the name of a tab once it is renamed', async () => {
  await bar([{ id: 'b', label: 'Two' }]);
  button('Two').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  const rename = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Rename')!;
  rename.focus();
  await press('Enter');
  await vi.waitFor(() => expect(document.activeElement).toBe(input('Thread name')));

  await press('Escape');
  expect(document.activeElement).toBe(button('Two'));
});

it('says whether a group is folded, on the button that folds it', async () => {
  await bar([{ id: 'a', label: 'One', groupId: 'g' }]);
  expect(button('Reviews').getAttribute('aria-expanded')).toBe('true');
  expect(button('Reviews group actions')).toBeInstanceOf(HTMLButtonElement);
});

it('pins and unpins the thread itself when its tab is let go beside one in the other row', async () => {
  const written: unknown[] = [];
  sys.attach({
    tell: () => {},
    ask: (_to, _name, args) => {
      written.push(args);
      return () => {};
    },
    follow: () => ({ stop: () => {} }),
  });
  await bar([
    { id: 'p', label: 'Pinned', pinned: true },
    { id: 'a', label: 'One' },
    { id: 'b', label: 'Two' },
  ]);
  const tab = (id: string) => document.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const drag = (type: string, on: Element) =>
    on.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { dataTransfer: { setData() {} } }));
  const carry = async (id: string, beside: string) => {
    const row = tab(beside).closest('[data-container]')!;
    drag('dragstart', tab(id));
    drag('dragover', row);
    drag('drop', row);
    await nextTick();
  };

  await carry('a', 'p');
  expect(written).toContainEqual(expect.objectContaining({ threadId: 'a', key: 'pinned', value: true }));
  await carry('p', 'b');
  expect(written).toContainEqual(expect.objectContaining({ threadId: 'p', key: 'pinned', value: false }));
});
