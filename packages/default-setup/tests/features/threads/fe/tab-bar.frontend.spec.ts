import { afterEach, beforeEach, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { system } from '@apackdev/state';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import TabBar from '#features/threads/fe/canvas/agent/tabs/tab-bar.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide } from '#generated/state-fe.ts';
import type { Tab } from '#generated/types.ts';
import { mount, unmountAll } from '../../../_support/page.ts';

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
const bar = (tabs: Omit<Tab, 'artifacts'>[]) => mount(TabBar, { tabs: tabs.map((tab) => ({ ...tab, artifacts: [] })), activeTabId: 'a', tabGroups: [group] }, (app) => provide(app, sys));
const rowOf = (id: string) => document.querySelector(`[data-tab-id="${id}"]`)?.closest('[data-container]')?.getAttribute('data-container');

it('shows a thread in its group', async () => {
  await bar([{ id: 'a', label: 'One', groupId: 'g' }, { id: 'b', label: 'Two' }]);
  await nextTick();
  expect(document.querySelector('[data-tab-id="a"]')?.getAttribute('data-group-id')).toBe('g');
  expect([rowOf('a'), rowOf('b')]).toEqual(['main', 'main']);
});

it('keeps a thread pinned out of its group in the pinned row', async () => {
  await bar([{ id: 'a', label: 'One', groupId: 'g', pinned: true }, { id: 'b', label: 'Two' }]);
  await nextTick();
  expect([rowOf('a'), rowOf('b')]).toEqual(['pinned', 'main']);
});
