// The menu of a file git names, in the changes and in a pull request: Copy path is where the file is on disk, which the
// folder that is open does not say when it is one inside the checkout, and Copy relative path is the name git has for it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { settle } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/fe.ts';
import ChangesList from '#features/code/fe/features/commit/ChangesList.vue';
import { comparisonWith } from '#features/code/fe/features/pull-request/comparison.ts';
import PRComparison from '#features/code/fe/features/pull-request/PRComparison.vue';
import { mount, press, unmountAll } from '../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';
import { quietShell } from '../_support/shell.ts';
import { statusOf } from '../features/commit/_support/commit.ts';

const FILE = 'packages/app/a.ts';
const CHANGED = [{ path: FILE, status: 'modified' as const, staged: false }];
let h: CodeSurface;
const written = vi.fn<(text: string) => Promise<boolean>>(async () => true);

beforeEach(async () => {
  startFeTestRuntime({ settings: fakeSettings(), stateSystem: quietShell() });
  vi.stubGlobal('electronAPI', { clipboard: { writeText: written } });
  h = await startCode({ baseDirectory: '/work/packages' });
  await h.latestAsk('readStatus').answer(statusOf({ files: CHANGED }));
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const rows: [string, Component, Record<string, unknown>][] = [
  ['a changed file', ChangesList, {}],
  ['a file of a pull request', PRComparison, { comparison: comparisonWith('main'), files: CHANGED }],
];

/** The row the file is shown by, under those of its folders where they have one */
const shown = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].at(-1)!;

it.each(rows)('copies where %s is on disk, and its name in the repository', async (_what, row, props) => {
  await mount(row, props, (app) => provide(app, h.sys));
  const pick = async (label: string) => {
    shown().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const item = await vi.waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) => each.textContent?.trim() === label);
      if (!found) throw new Error(`no ${label} in the menu`);
      return found;
    });
    item.focus();
    await press('Enter');
    await settle();
  };

  await pick('Copy path');
  expect(h.latestAsk('resolvePath').event).toMatchObject({ path: FILE, checkoutOf: '/work/packages' });
  await h.latestAsk('resolvePath').answer(`/work/${FILE}`);
  expect(written.mock.calls).toEqual([[`/work/${FILE}`]]);

  await pick('Copy relative path');
  expect(written.mock.calls.slice(1)).toEqual([[FILE]]);
});
