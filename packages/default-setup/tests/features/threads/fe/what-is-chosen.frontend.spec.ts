// What is chosen under the message, in a whole chat over the backend: a chat that has not started keeps it in the window, and
// starts its thread with it. A thread keeps its own
import { leaveNothing, openThreads, thread } from '../../../_support/threads-window.ts';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import type { IdOf } from '@apackdev/sdk/define';
import { settles } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Chat from '#features/threads/fe/chat/chat.vue';
import type { FoundModels } from '#features/agents/be/provider.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { claudeModes } from '#features/agents/be/providers/claude-code/settings.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { addSession, sessionsOf } from '#features/agents/be/repository.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { rememberFolder } from '#features/code/be/last-folder.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { ask } from '#generated/events.ts';
import { query, transact } from '#generated/ears.ts';
import { CLAUDE_MODELS } from '../../../_support/agent-infos.ts';
import { standInForLayout } from '../../../_support/chat-input.ts';
import { button, press } from '../../../_support/page.ts';
import { choose, offered, openMenu } from '../../../_support/pointer.ts';

const CODEX_MODELS: FoundModels = { own: 'large', models: [{ id: 'large', label: 'Large', efforts: ['low', 'high'], effort: 'low' }] };

beforeEach(() => {
  standInForLayout();
  vi.spyOn(claudeCode, 'modelsIn').mockResolvedValue(CLAUDE_MODELS);
  vi.spyOn(codexAgent, 'modelsIn').mockResolvedValue(CODEX_MODELS);
});
afterEach(() => {
  leaveNothing();
  vi.unstubAllGlobals();
});

const pickers = () => [...byRole('group', 'Agent, model and mode').querySelectorAll('button')];
/** The agent, its model and its mode that are shown under the message, once all of it is known */
const shows = (...expected: string[]) => settles(() => expect(pickers().map((one) => one.textContent!.trim())).toEqual(expected));
const agentPicker = () => pickers()[0]!;
const modelPicker = () => pickers()[1]!;
const modePicker = () => pickers()[2]!;
const message = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!;
const settingsOf = (mode: string) => claudeModes.find(({ id }) => id === mode)!.settings;
const threads = () => query.of('Thread').ids();
/** Waits for the window to have gone to the thread that a message started, which shows it */
const showsSaid = (text: string) => settles(() => expect(document.body.textContent).toContain(text));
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
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  await choose(modePicker(), 'Ask');
  await choose(modelPicker(), 'Mini 5');
  await choose(modelPicker(), 'Effort', 'High');
  await shows('Claude Code', 'Mini 5 High', 'Ask');
  expect([threads(), sessionsOf(other)]).toEqual([[other], []]);

  await say('Look at the tides');
  const started = await settles(() => {
    const id = threads().find((one) => one !== other);
    expect(id).toBeDefined();
    return id as IdOf;
  });
  const settings = { ...settingsOf('ask'), model: 'mini', effort: 'high' };
  expect(sessionsOf(started)).toMatchObject([{ provider: 'claude-code', settings }]);
  await showsSaid('Look at the tides');
  await shows('Claude Code', 'Mini 5 High', 'Ask');
  send({ type: 'OPEN_THREAD_CHAT', threadId: other });
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
});

it('is another model with another agent, in a chat that has not started either', async () => {
  await openThreads(Chat);
  newThread().click();
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  await choose(modelPicker(), 'Mini 5');
  await choose(modelPicker(), 'Effort', 'High');
  await choose(modePicker(), 'Ask');
  await shows('Claude Code', 'Mini 5 High', 'Ask');
  await choose(agentPicker(), 'Codex');
  await shows('Codex', 'Large Low', 'Ask');
  await choose(agentPicker(), 'Claude Code');
  await shows('Claude Code', 'Fake 5 Medium', 'Ask');
});

it('is not the mode of another agent in which that does everything unasked: the user says it of each', async () => {
  await openThreads(Chat);
  newThread().click();
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  await choose(modePicker(), 'Everything');
  await choose(agentPicker(), 'Claude Code');
  await shows('Claude Code', 'Fake 5 Medium', 'Everything');
  await choose(agentPicker(), 'Codex');
  await settles(() => expect(modelPicker().textContent!.trim()).toBe('Large Low'));
  expect(modePicker().textContent!.trim()).toBe('Edits');
  await say('Look at the tides');
  const [started] = await settles(() => {
    expect(threads()).toHaveLength(1);
    return threads() as IdOf[];
  });
  expect(agentViews.chosen({ threadId: started })).toMatchObject({ agent: 'codex', mode: 'edits' });
});

it('is asked of its agent once for each chat in which nobody chose it, and again each time that somebody looks', async () => {
  /** A thread in a mode of its own, by which the window is seen to have gone there */
  const chatIn = (mode: string, settings = {}) => {
    const threadId = thread(mode);
    transact(() => addSession({ thread: threadId, provider: claudeCode.id, settings: { ...settingsOf(mode.toLowerCase()), ...settings } }));
    return { threadId, mode };
  };
  const chosen = chatIn('Auto', { model: 'mini' });
  const [one, other, first] = [chatIn('Ask'), chatIn('Plan'), chatIn('Edits')];
  const { send } = await openThreads(Chat);
  const open = async ({ threadId, mode }: ReturnType<typeof chatIn>, model: string) => {
    send({ type: 'OPEN_THREAD_CHAT', threadId });
    await shows('Claude Code', model, mode);
  };
  await open(first, 'Fake 5 Medium');
  const modelsIn = vi.mocked(claudeCode.modelsIn);
  modelsIn.mockClear();
  // It may go by another since it said so, or can't say so any more
  modelsIn.mockResolvedValueOnce({ ...CLAUDE_MODELS, own: 'mini' }).mockRejectedValue(new Error('It gave no answer'));
  await open(one, 'Mini 5');
  await open(other, 'Mini 5');
  await settles(() => expect(modelsIn).toHaveBeenCalledTimes(2));
  for (const each of [chosen, one, first, other]) await open(each, 'Mini 5');

  await openMenu(modelPicker());
  const menu = () => document.querySelector('[role="menu"]')!.textContent;
  await settles(() => expect(menu()).toContain("Couldn't ask Claude Code for its models: It gave no answer"));
  expect(modelsIn).toHaveBeenCalledTimes(3);
  await press('Escape');

  modelsIn.mockResolvedValue(CLAUDE_MODELS);
  await openMenu(modelPicker());
  await settles(() => expect(offered().slice(0, 3)).toEqual(CLAUDE_MODELS.models.map(({ label }) => label)));
  expect(menu()).not.toContain('It gave no answer');
  await press('Escape');
  await shows('Claude Code', 'Fake 5 Medium', 'Plan');
});

it('is asked of its agent again where Code goes to another folder, which a new thread is to work in then', async () => {
  rememberFolder('/work/atlas');
  await openThreads(Chat);
  newThread().click();
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  const modelsIn = vi.mocked(claudeCode.modelsIn);
  modelsIn.mockClear();
  modelsIn.mockResolvedValue({ ...CLAUDE_MODELS, own: 'mini' });
  rememberFolder('/work/tides');
  await shows('Claude Code', 'Mini 5', 'Edits');
  expect(modelsIn.mock.calls.map(([folder]) => folder?.cwd)).toEqual(['/work/tides']);
});

it('is the thread’s own at once where one is open, and what is shown is what holds there, whoever chose it', async () => {
  const id = thread('Release');
  await openThreads(Chat);
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  await choose(modePicker(), 'Everything');
  await choose(modelPicker(), 'Mini 5');
  await shows('Claude Code', 'Mini 5', 'Everything');
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ model: 'mini', mode: 'everything' });

  expect(await ask('agents', 'choose', { threadId: id, model: 'fake', effort: 'max', mode: 'plan' })).toMatchObject({ ok: true });
  await shows('Claude Code', 'Fake 5 Max', 'Plan');
  await choose(agentPicker(), 'Codex');
  // In the mode that the one was in which answered before, the other is too. It has models of its own
  await shows('Codex', 'Large Low', 'Plan');
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ agent: 'codex', model: 'large', mode: 'plan' });
});

it('is the mode that plans for what is said with /plan, in a thread that is started with it and in one that is open', async () => {
  const other = thread('Tides');
  const { send } = await openThreads(Chat);
  newThread().click();
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  const plan = async (what: string) => {
    message().editor!.view.dispatch(message().editor!.state.tr.insertText(`/plan ${what}`));
    await settle();
    button('Send').click();
  };
  await plan('the garden');
  const started = await settles(() => {
    const id = threads().find((one) => one !== other);
    expect(id).toBeDefined();
    return id as IdOf;
  });
  await showsSaid('the garden');
  await shows('Claude Code', 'Fake 5 Medium', 'Plan');
  send({ type: 'OPEN_THREAD_CHAT', threadId: other });
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  await plan('the harbour');
  await shows('Claude Code', 'Fake 5 Medium', 'Plan');
  for (const [id, said] of [
    [started, 'the garden'],
    [other, 'the harbour'],
  ] as const) {
    expect(threadQueries.messages(id)[0]).toMatchObject({ sender: 'user', text: said });
    expect(sessionsOf(id)).toMatchObject([{ settings: settingsOf('plan') }]);
  }
});

it('is the next mode by Shift+Tab in the message, which goes back to the one before on what is beside it', async () => {
  const id = thread('Release');
  await openThreads(Chat);
  await shows('Claude Code', 'Fake 5 Medium', 'Edits');
  message().focus();
  expect(await press('Tab', { shiftKey: true })).toBe(true);
  await shows('Claude Code', 'Fake 5 Medium', 'Plan');
  modePicker().focus();
  expect(await press('Tab', { shiftKey: true })).toBe(false);
  await settle();
  expect(agentViews.chosen({ threadId: id })).toMatchObject({ mode: 'plan' });
});
