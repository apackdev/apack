// The chat while it is shut: the canvas has the window, and of the chat its bar is left. What is being written waits there, and
// whoever opens something in the chat opens the chat with it.
import { leaveNothing, openThreads, thread } from '../../../_support/threads-window.ts';
import { settles } from '@apackdev/sdk/testing';
import { settle } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Chat from '#features/threads/fe/chat/chat.vue';
import { standInForLayout } from '../../../_support/chat-input.ts';
import { button, press } from '../../../_support/page.ts';

beforeEach(standInForLayout);
afterEach(() => {
  leaveNothing();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The chat in a window, shut */
async function openShut() {
  const window = await openThreads(Chat);
  window.shell.stateSystem.send({ ref: 'host/application' }, { type: 'RESIZE_PANEL', panel: 'canvas', size: 95 });
  await settle();
  return { ...window, sizes: () => window.shell.read()!.data.panelSizes };
}

const isOutOfReach = (element: Element) => element.closest('[inert]') !== null;
const field = () => document.querySelector('form[aria-label="New message"]')!;
const newThread = () => [...document.querySelectorAll('button')].find((one) => /^New\s+thread$/.test(one.textContent!.trim()))!;

it('is its bar alone, and has what is written in it again once it opens', async () => {
  const { sizes } = await openShut();
  const written = field();
  expect(isOutOfReach(written)).toBe(true);
  expect(isOutOfReach(newThread())).toBe(false);

  newThread().click();
  await settle();
  expect(sizes().canvasHeight).toBe(50);
  expect(field()).toBe(written);
  expect(isOutOfReach(written)).toBe(false);
});

it('opens for a thread the person opens from anywhere, and stays shut for one that a flow or an agent opens', async () => {
  const threadId = thread('Tides');
  const { send, sizes } = await openShut();
  send({ type: 'SHOW_THREAD', threadId });
  expect(sizes().canvasHeight).toBe(95);
  send({ type: 'OPEN_THREAD_CHAT', threadId });
  expect(sizes().canvasHeight).toBe(50);
});

it('opens with the messages to go back to, which two presses of Escape ask for from anywhere', async () => {
  const { sizes } = await openShut();
  vi.useFakeTimers({ toFake: ['Date'] });
  await press('Escape');
  expect(sizes().canvasHeight).toBe(95);
  await press('Escape');
  expect(sizes().canvasHeight).toBe(50);
});

it('makes room for the canvas, where the name of its thread shows what was made in it', async () => {
  thread('Tides', { lastVisitedTimestamp: 100 });
  const { shell, sizes } = await openShut();
  shell.stateSystem.send({ ref: 'host/application' }, { type: 'MAXIMIZE_CHAT' });
  expect(sizes().chatMaximized).toBe(true);
  (await settles(() => button('Tides: show its artifacts'))).click();
  expect(sizes().chatMaximized).toBe(false);
});
