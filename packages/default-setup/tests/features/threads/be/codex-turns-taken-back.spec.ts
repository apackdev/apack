// Turning a thread back takes turns off the app server's own thread, which counts turns and knows nothing of messages: a
// message whose turn never started is none of them, and a plan carried out is one that no message of the user's began
import { expect, it, vi } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands, chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { state } from '#generated/state.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as codexChat } from '../../../../src/content/actions/codex/chat.ts';
import { action as pauseTurn } from '../../../../src/content/actions/codex/pause-turn.ts';
import { codexThread, standInCodex } from '../../../content/actions/_support/stand-in-codex.ts';

/** The user's message as the chat keeps it, with the agent it is for, and what the flow then runs */
async function send(threadId: IdOf, text: string) {
  const { id } = chatCommands.addMessage({ threadId, sender: 'user', text, context: { agent: 'Codex' } });
  return { id, running: codexChat({ threadId, text, messageId: id }, services) };
}

/** A thread with three turns and a message that was stopped as its turn was starting, over an app that says what it asks */
async function conversation() {
  const app = await startApp({ systems: ['threads'] });
  const asked: { eventType: string; payload: Record<string, unknown> }[] = [];
  app.stateSystem.start(
    'default-setup/brain',
    state<{}, { type: 'TRIGGER_BRAIN_EVENT'; eventType: string; payload: Record<string, unknown> }>()({
      on: {
        TRIGGER_BRAIN_EVENT: ({ eventType, payload }) => {
          asked.push({ eventType, payload });
        },
      },
    }),
  );
  await app.connect();
  const codex = standInCodex();
  const threadId = codexThread();
  const finishTurn = async () => {
    codex.complete(`turn-${codex.started.length}`);
    await vi.waitFor(() => expect(turns.hasTurn(threadId)).toBe(false));
  };

  const first = await send(threadId, 'first');
  await first.running;
  await finishTurn();
  const reply = chatQueries.threadData(threadId)!.messages!.at(-1)!;

  codex.hold();
  const stopped = await send(threadId, 'stopped');
  await pauseTurn({ threadId }, services);
  codex.launch();
  await stopped.running;

  const third = await send(threadId, 'third');
  await third.running;
  await finishTurn();
  await codexChat({ threadId, text: 'Implement the plan.' }, services);
  await finishTurn();
  expect(codex.started).toHaveLength(3);

  return { app, asked, threadId, stoppedId: stopped.id, replyId: reply.id };
}

it.each(['REVERT_THREAD', 'SUMMARIZE_THREAD'] as const)('%s takes back the turns that were started', async (type) => {
  const { app, asked, threadId, stoppedId } = await conversation();

  await app.send('threads', { type, threadId, messageId: stoppedId });
  await app.settle();

  expect(asked).toEqual([{ eventType: 'thread.revert', payload: expect.objectContaining({ codexDeletedTurnCount: 2 }) }]);
});

it('a fork leaves out the turns that were started after it', async () => {
  const { app, asked, threadId, replyId } = await conversation();

  expect(await app.ask('threads', { type: 'FORK_THREAD', threadId, messageId: replyId })).toMatchObject({ ok: true });

  expect(asked).toEqual([{ eventType: 'thread.fork', payload: expect.objectContaining({ codexTurnsAfterFork: 2 }) }]);
});
