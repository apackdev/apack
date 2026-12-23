// Compacting a Codex thread is a turn of it, and its text hides every message before it: only a summary may
import { expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import { chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as pauseTurn } from '../../../../src/content/actions/codex/pause-turn.ts';
import { action as summarize } from '../../../../src/content/actions/codex/handle-summarize.ts';
import { killTurn } from '../../../../src/content/actions/codex/_helpers/thread-context.ts';
import { codexThread, sendToCodex, standInCodex } from '../_support/stand-in-codex.ts';

const messages = (threadId: any) => chatQueries.threadData(threadId)!.messages! as any[];
/** What the thread was summed up as, each hiding the messages before it */
const summaries = (threadId: any) =>
  messages(threadId)
    .filter((message) => message.sender === 'marker')
    .map((message) => message.text);

it('sends what waited for the summary once it is there', async () => {
  const codex = standInCodex();
  const threadId = codexThread({ threadId: 'codex-1' });
  expect(await summarize({ threadId }, services)).toMatchObject({ success: true, compacting: true });

  expect(await sendToCodex(threadId, 'and then this')).toEqual({ success: true, queued: true });
  codex.begin('turn-1');
  codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'The summary' });
  codex.complete('turn-1');

  await vi.waitFor(() => expect(codex.started).toHaveLength(1));
  expect(codex.started[0]!.text).toContain('and then this');
  expect(summaries(threadId)).toEqual(['The summary']);
  turns.endTurn(threadId);
});

it('says it is done when the app server says nothing of what it kept, and hides nothing', async () => {
  const codex = standInCodex();
  const threadId = codexThread({ threadId: 'codex-1' });
  await summarize({ threadId }, services);

  // That of the turn the rollback took off the thread
  codex.complete('turn-0', 'interrupted');
  codex.begin('turn-1');
  codex.complete('turn-1');

  await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));
  expect(messages(threadId).map((message) => message.text)).toEqual(['Codex compacted the conversation up to here.']);
  expect(summaries(threadId)).toEqual([]);
});

it.each([
  [
    'the user stops it',
    async (codex: ReturnType<typeof standInCodex>) => {
      codex.begin('turn-1');
      codex.complete('turn-1', 'interrupted');
    },
  ],
  [
    'the thread is taken from it',
    async (_: ReturnType<typeof standInCodex>, threadId: string) => {
      killTurn(services, threadId);
    },
  ],
])('says nothing was compacted when %s', async (_, end) => {
  const codex = standInCodex();
  const threadId = codexThread({ threadId: 'codex-1' });
  await summarize({ threadId }, services);

  await end(codex, threadId);

  await vi.waitFor(() => expect(messages(threadId).map((message) => message.text)).toEqual(['Nothing was compacted.']));
});

it('hides nothing when the user stops it, whatever of the summary was there', async () => {
  const codex = standInCodex();
  const threadId = codexThread({ threadId: 'codex-1' });
  await summarize({ threadId }, services);
  codex.begin('turn-1');
  codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'Half of the sum' });

  await pauseTurn({ threadId }, services);
  codex.complete('turn-1', 'interrupted');

  await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));
  expect(summaries(threadId)).toEqual([]);
});

it('hides nothing when it could not be started, says so, and sends what waited', async () => {
  let fail: (error: Error) => void = () => {};
  const codex = standInCodex({
    compact: () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  });
  const threadId = codexThread({ threadId: 'codex-1' });
  const summarizing = summarize({ threadId }, services);
  await vi.waitFor(() => expect(turns.hasTurn(threadId)).toBe(true));
  await sendToCodex(threadId, 'and then this');

  fail(new Error('the server is busy'));

  expect(await summarizing).toMatchObject({ success: false, error: 'the server is busy' });
  expect(messages(threadId).map((message) => message.text)).toContain('⚠️ Codex summarize failed — the server is busy.');
  expect(summaries(threadId)).toEqual([]);
  expect(codex.started.map((turn) => turn.text)).toEqual([expect.stringContaining('and then this')]);
  turns.endTurn(threadId);
});
