// Where the keys go as a thread comes up in the chat. The user may be writing somewhere else in the window, and what they
// type on is not to end up in a message.
import { leaveNothing, openThreads, thread } from '../../../_support/threads-window.ts';
import { settles } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import type { IdOf } from '@apackdev/sdk/define';
import Chat from '#features/threads/fe/chat/chat.vue';
import ThreadTabs from '#features/threads/fe/components/ThreadTabs.vue';
import { provide } from '#generated/fe.ts';
import { standInForLayout } from '../../../_support/chat-input.ts';
import { button, focused, mount, press, unmountAll } from '../../../_support/page.ts';
import { openPopover } from '../../../_support/popover.ts';

beforeEach(standInForLayout);
afterEach(() => {
  leaveNothing();
  vi.unstubAllGlobals();
});

const MESSAGE = 'Message the agent';
const NOTE = 'A note';

/** The chat of a window, which had this thread open */
async function openChat(topic: string) {
  const first = thread(topic);
  const { shell, send } = await openThreads(Chat);
  await takesKeys();
  const draw = (component: Component) => mount(component, {}, (page) => provide(page, shell.stateSystem));
  return { first, send, draw };
}

/** The user writes in another text of the window */
function writeNote() {
  const note = document.body.appendChild(document.createElement('textarea'));
  note.setAttribute('aria-label', NOTE);
  note.focus();
}

const newThread = () => [...document.querySelectorAll('button')].find((one) => /^New\s+thread$/.test(one.textContent!.trim()))!;
const takesKeys = () => settles(() => expect(focused()).toBe(MESSAGE));
/** The thread that is up. The message has the keys two frames later, where it takes them */
async function isUp(topic: string) {
  await settles(() => button(`${topic}, open artifacts`));
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
}

it('has them as the window opens, and takes them for a thread the user opens or starts', async () => {
  const { send } = await openChat('Release');

  writeNote();
  send({ type: 'OPEN_THREAD_CHAT', threadId: thread('Tides') });
  await takesKeys();

  writeNote();
  newThread().click();
  await takesKeys();
});

it('leaves them in what is open over the window, which would close', async () => {
  const { send } = await openChat('Release');
  const over = await openPopover();
  send({ type: 'OPEN_THREAD_CHAT', threadId: thread('Tides') });
  await isUp('Tides');
  expect(over.hasKeys()).toBe(true);
});

it('leaves them where they are for one that a flow or an agent shows', async () => {
  const { send } = await openChat('Release');

  writeNote();
  send({ type: 'SHOW_THREAD', threadId: thread('Tides') });
  await isUp('Tides');
  expect(focused()).toBe(NOTE);
});

it('takes them as the open thread is closed, where nothing else has them then', async () => {
  const { first, send, draw } = await openChat('Release');
  await draw(ThreadTabs);
  const tab = (id: IdOf) => settles(() => document.querySelector<HTMLElement>(`[data-tab="${id}"]`) ?? expect.fail(`No tab of ${id}`));
  /** One more thread, which the user has opened, and its tab */
  const open = async (topic: string) => {
    const id = thread(topic);
    send({ type: 'OPEN_THREAD_CHAT', threadId: id });
    await isUp(topic);
    return tab(id);
  };

  // The button on a tab is the pointer's, which leaves the focus on it
  const byPointer = (await open('Tides')).querySelector('button')!;
  byPointer.focus();
  byPointer.click();
  await isUp('Release');
  expect(focused()).toBe(MESSAGE);

  (await open('Ebb')).focus();
  await press('Delete');
  await isUp('Release');
  expect(document.activeElement).toBe(await tab(first));

  await open('Neap');
  writeNote();
  send({ type: 'CLOSE_ACTIVE_TAB' });
  await isUp('Release');
  expect(focused()).toBe(NOTE);
});

it('has them again once it is drawn anew where it had them, after what was written, and else does not take them', async () => {
  const { draw } = await openChat('Release');
  const field = () => document.activeElement as TiptapEditorHTMLElement;
  field().editor!.commands.insertContent('Half a mess');

  // As the window does once its server was restarted, with everything else in it: nothing has the keys then
  unmountAll();
  await draw(Chat);
  await takesKeys();
  field().editor!.commands.insertContent('age');
  expect(field().textContent).toBe('Half a message');

  writeNote();
  unmountAll();
  await draw(Chat);
  await isUp('Release');
  expect(document.activeElement === document.body).toBe(true);
});

it('leaves them with what the user has gone to before its text was there', async () => {
  const { draw } = await openChat('Release');
  unmountAll();
  const drawn = draw(Chat);
  writeNote();
  await drawn;
  await isUp('Release');
  expect(focused()).toBe(NOTE);
});
