// The mouse's back and forward buttons take the open surface through where the person was in it.
import { expect, it } from 'vitest';
import { state } from '@apackdev/state';
import type { Surface } from '@apackdev/sdk/fe';
import { createShell } from '../../../../src/fe/index.ts';
import { fakeShell } from './fakes.ts';

it('goes back and forward by the two buttons, and leaves the others to the page', () => {
  const heard: string[] = [];
  const record = ({ type }: { type: string }) => void heard.push(type);
  const machine = state<object, { type: 'NAVIGATE_BACK' } | { type: 'NAVIGATE_FORWARD' }>()({
    on: { NAVIGATE_BACK: record, NAVIGATE_FORWARD: record },
  });
  const board = { id: 'mine/board', label: 'Board', icon: 'Zap', state: machine, canvas: {} } as unknown as Surface;
  const window = new EventTarget();
  const app = createShell({ ...fakeShell({ surfaces: [board] }).options, target: window }).start();

  /** Whether the page may still act on the press */
  const press = (button: number) => window.dispatchEvent(Object.assign(new Event('mousedown', { cancelable: true }), { button }));
  expect([0, 1, 2, 3, 4].map(press)).toEqual([true, true, true, false, false]);
  expect(heard).toEqual(['NAVIGATE_BACK', 'NAVIGATE_FORWARD']);
  app.stop();
});
