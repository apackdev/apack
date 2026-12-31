// What is chosen under the message, in a whole chat over the backend: a chat that has not started keeps it in the window, and
// starts its thread with it. A thread keeps its own
import { leaveNothing, openThreads, thread } from '../../../_support/threads-window.ts';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import type { IdOf } from '@apackdev/sdk/define';
import { settles } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Chat from '#features/threads/fe/chat/chat.vue';
import { claudeModes } from '#features/agents/be/providers/claude-code/settings.ts';
import { sessionsOf } from '#features/agents/be/repository.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { ask } from '#generated/events.ts';
import { query } from '#generated/ears.ts';
import { standInForLayout } from '../../../_support/chat-input.ts';
import { button, press } from '../../../_support/page.ts';
import { choose } from '../../../_support/pointer.ts';

beforeEach(standInForLayout);
afterEach(() => {
  leaveNothing();
  vi.unstubAllGlobals();
});

const MODES = ['Ask', 'Edits', 'Plan', 'Auto', 'Everything', 'Custom'];
const pickers = () => [...byRole('group', 'Agent and mode').querySelectorAll('button')];
/** The agent and the mode that are shown under the message, once both are known */
const shows = (...expected: string[]) => settles(() => expect(pickers().map((one) => one.textContent!.trim())).toEqual(expected));
const modePicker = () => pickers().find((one) => MODES.includes(one.textContent!.trim()))!;
const message = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
const settingsOf = (mode: string) => claudeModes.find(({ id }) => id === mode)!.settings;
const threads = () => query.of('Thread').ids();
const newThread = () => [...document.querySelectorAll('button')].find((one) => /^New\s+thread$/.test(one.textContent!.trim()))!;

/** Writes in the message, and sends it */
async function say(text: string) {
  message().editor!.commands.setContent(text);
  await settle();
  button('Send').click();
  await settle();
}

it('is kept until the thread is there that a message starts, which has it from its first turn on, and no other thread', async () => {
  const other = thread('Tides');
  const { send } = await openThreads(Chat);
  newThread().click();
  await shows('Claude Code', 'Edits');
  await choose(modePicker(), 'Ask');
  await shows('Claude Code', 'Ask');
  expect([threads(), sessionsOf(other)]).toEqual([[other], []]);

  await say('Look at the tides');
  const started = await settles(() => {
    const id = threads().find((one) => one !== other);
    expect(id).toBeDefined();
    return id as IdOf;
  });
  expect(sessionsOf(started)).toMatchObject([{ provider: 'claude-code', settings: settingsOf('ask') }]);
  await shows('Claude Code', 'Ask');
  send({ type: 'OPEN_THREAD_CHAT', threadId: other });
  await shows('Claude Code', 'Edits');
});

it('is the thread’s own at once where one is open, and what is shown is what holds there, whoever chose it', async () => {
  const id = thread('Release');
  await openThreads(Chat);
  await shows('Claude Code', 'Edits');
  await choose(modePicker(), 'Everything');
  await shows('Claude Code', 'Everything');
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ mode: 'everything' });

  expect(await ask('agents', 'choose', { threadId: id, mode: 'plan' })).toMatchObject({ ok: true });
  await shows('Claude Code', 'Plan');
  await choose(pickers()[0]!, 'Codex');
  // How the one works that answered before, the other does too
  await shows('Codex', 'Plan');
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ agent: 'codex', mode: 'plan' });
});

it('is the next mode by Shift+Tab in the message, which goes back to the one before on what is beside it', async () => {
  const id = thread('Release');
  await openThreads(Chat);
  await shows('Claude Code', 'Edits');
  message().focus();
  expect(await press('Tab', { shiftKey: true })).toBe(true);
  await shows('Claude Code', 'Plan');
  modePicker().focus();
  expect(await press('Tab', { shiftKey: true })).toBe(false);
  await settle();
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ mode: 'plan' });
});
