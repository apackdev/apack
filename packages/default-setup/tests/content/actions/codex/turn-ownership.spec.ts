// A Codex thread runs one turn at a time too, from its message being taken to the app server saying the turn is over
import { expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as pauseTurn } from '../../../../src/content/actions/codex/pause-turn.ts';
import { chatCommands, chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { killTurn } from '../../../../src/content/actions/codex/_helpers/thread-context.ts';
import { codexState, codexThread, sendToCodex, standInCodex } from '../_support/stand-in-codex.ts';

it('keeps a message sent while a turn is being started until that turn is over', async () => {
  const codex = standInCodex();
  const threadId = codexThread();
  codex.hold();
  const first = sendToCodex(threadId, 'first');

  expect(await sendToCodex(threadId, 'second')).toEqual({ success: true, queued: true });
  codex.launch();
  await first;
  expect(codex.started).toHaveLength(1);

  codex.begin('turn-1');
  codex.complete('turn-1');
  await vi.waitFor(() => expect(codex.started).toHaveLength(2));
  expect(codex.started[1]!.text).toContain('second');
  codex.complete('turn-2');
  await vi.waitFor(() => expect(turns.hasTurn(threadId)).toBe(false));
});

it('keeps a message sent after a stop until the app server has stopped the turn', async () => {
  const codex = standInCodex();
  const threadId = codexThread();
  await sendToCodex(threadId, 'first');
  codex.begin('turn-1');
  await pauseTurn({ threadId }, services);
  expect(codex.interrupted).toEqual(['turn-1']);

  expect(await sendToCodex(threadId, 'second')).toEqual({ success: true, queued: true });
  codex.complete('turn-1', 'interrupted');

  await vi.waitFor(() => expect(codex.started).toHaveLength(2));
  codex.complete('turn-2');
  await vi.waitFor(() => expect(turns.hasTurn(threadId)).toBe(false));
});

it('starts nothing for a turn stopped while it was being started', async () => {
  const codex = standInCodex();
  const threadId = codexThread();
  codex.hold();
  const first = sendToCodex(threadId, 'first');

  await pauseTurn({ threadId }, services);
  codex.launch();
  await first;

  expect(codex.started).toEqual([]);
  expect(turns.hasTurn(threadId)).toBe(false);
});

it.each([
  [
    'stopped as it was starting',
    async (codex: ReturnType<typeof standInCodex>, threadId: ReturnType<typeof codexThread>) => {
      codex.hold();
      const first = sendToCodex(threadId, 'first');
      await pauseTurn({ threadId }, services);
      codex.launch();
      await first;
    },
  ],
  [
    'refused by the app server',
    async (codex: ReturnType<typeof standInCodex>, threadId: ReturnType<typeof codexThread>) => {
      codex.refuseTurn(new Error('the server is busy'));
      await sendToCodex(threadId, 'first');
    },
  ],
])('tells the app server of the conversation with the next message when the first turn was %s', async (_how, first) => {
  const codex = standInCodex();
  const threadId = codexThread();
  chatCommands.addMessage({ threadId, sender: 'user', text: 'what was said before Codex' });
  await first(codex, threadId);
  expect(codexState(threadId).threadId, 'the thread opened for it was told nothing').toBeUndefined();

  await sendToCodex(threadId, 'second');

  expect(codex.started.at(-1)!.text).toContain('what was said before Codex');
  expect(codexState(threadId).threadId).toBe('codex-1');
  turns.endTurn(threadId);
});

it('stops a turn the user stopped before the app server said it had started', async () => {
  const codex = standInCodex();
  const threadId = codexThread();
  codex.holdTurn();
  const first = sendToCodex(threadId, 'first');
  await vi.waitFor(() => expect(codex.started).toHaveLength(1));
  await pauseTurn({ threadId }, services);
  expect(codex.interrupted, 'it has no id to be stopped by yet').toEqual([]);

  codex.begin('turn-1');

  expect(codex.interrupted).toEqual(['turn-1']);
  codex.launch();
  await first;
  codex.complete('turn-1', 'interrupted');
  await vi.waitFor(() => expect(turns.hasTurn(threadId)).toBe(false));
});

it('goes on when the app server ends the turn before it, interrupted for this one', async () => {
  const codex = standInCodex();
  const threadId = codexThread();
  await sendToCodex(threadId, 'first');
  codex.begin('turn-1');
  killTurn(services, threadId);
  codex.holdTurn();
  const second = sendToCodex(threadId, 'second');
  await vi.waitFor(() => expect(codex.started).toHaveLength(2));

  // Before this turn has an id, and after
  codex.complete('turn-1', 'interrupted');
  expect(turns.hasTurn(threadId)).toBe(true);
  codex.begin('turn-2');
  codex.launch();
  await second;
  codex.complete('turn-1', 'interrupted');
  codex.say('error', { error: { message: 'the stream was cut' }, willRetry: false, turnId: 'turn-1' });
  codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'The answer.' });
  codex.complete('turn-2');

  await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));
  expect(codex.completed()[0]).toMatchObject({ text: 'second', hadErrors: false });
  const said = chatQueries.threadData(threadId)!.messages!.map((message) => message.text);
  expect(said).toContain('The answer.');
});
