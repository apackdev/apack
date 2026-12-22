// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import RunNodeListItem from '../../src/components/RunNodeListItem.vue';
import { byRole, mount, press, unmountAll } from '../_support/mount.ts';

beforeEach(() => {
  startFeTestRuntime({
    catalog: {
      status: () => 'ready',
      problem: () => undefined,
      frontend: () => [],
      references: () => [],
      steps: () => [],
      artifacts: () => [],
      blocks: () => [],
      events: () => [],
      dsl: () => [],
      subscribe: () => () => {},
    },
  });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

it('opens the flow a step ran from the keyboard, as a double click on it does', async () => {
  const opened = vi.fn();
  const node = { id: 'RunNode-1', kind: 'step', stepNodeType: 'flow', label: 'Send mail', status: 'completed', input: {} };
  await mount(RunNodeListItem, { node, onOpenFlow: opened });
  byRole('button', 'Send mail').focus();
  await press('Enter');

  byRole('button', 'Open flow').focus();
  await press('Enter');
  expect(opened).toHaveBeenCalledExactlyOnceWith('RunNode-1');
});
