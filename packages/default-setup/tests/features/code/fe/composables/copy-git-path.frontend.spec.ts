// The menu of a file git names, in the changes and in a pull request: Copy Path is where the file is on disk, which the
// folder that is open does not say when it is one inside the checkout, and Copy Relative Path is the name git has for it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide } from '#generated/state-fe.ts';
import codeState from '#features/code/fe/state.ts';
import GitFileItem from '#features/code/fe/features/commit/GitFileItem.vue';
import FileTreeItem from '#features/code/fe/features/pull-request/FileTreeItem.vue';
import { button, mount, press, unmountAll } from '../../../../_support/page.ts';
import { startMachine } from '../_support/asks.ts';

const FILE = 'packages/app/a.ts';
const started = () => startMachine(codeState, { id: 'default-setup/code' });
let h: ReturnType<typeof started>;
const written = vi.fn<(text: string) => Promise<boolean>>(async () => true);

beforeEach(async () => {
  startFeTestRuntime();
  vi.stubGlobal('electronAPI', { clipboard: { writeText: written } });
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work/packages' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const rows: [string, Component, Record<string, unknown>][] = [
  ['a changed file', GitFileItem, { file: { path: FILE, status: 'modified', staged: false }, isSelected: false }],
  ['a file of a pull request', FileTreeItem, { item: { name: 'a.ts', path: FILE, type: 'file', status: 'modified' } }],
];

it.each(rows)('copies where %s is on disk, and its name in the repository', async (_what, row, props) => {
  await mount(row, props, (app) => provide(app, h.sys));
  const pick = async (label: string) => {
    button('a.ts').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const item = await vi.waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) => each.textContent?.trim() === label);
      if (!found) throw new Error(`no ${label} in the menu`);
      return found;
    });
    item.focus();
    await press('Enter');
  };

  await pick('Copy Path');
  expect(h.latestAsk('explorer.RESOLVE_PATH').event).toMatchObject({ path: FILE, checkoutOf: '/work/packages' });
  await h.latestAsk('explorer.RESOLVE_PATH').answer({ path: `/work/${FILE}` });
  expect(written.mock.calls).toEqual([[`/work/${FILE}`]]);

  await pick('Copy Relative Path');
  expect(written.mock.calls.slice(1)).toEqual([[FILE]]);
});
