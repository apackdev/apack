// What becomes of an answer the user gives to something a Codex turn asked: the Codex flow run on the brain, as the
// threads system fires it, over the app server's stand-in and the app's own thread rows and messages
import { beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatQueries, chatCommands } from '../../../../src/features/threads/be/repository/index.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as reconcileState } from '../../../../src/content/actions/codex/reconcile-state.ts';
import { actionLabel, writeDefaultFlows } from '../../../_support/flows.ts';
import { codexQuestion, codexState, codexThread, sendToCodex, standInCodex } from '../_support/stand-in-codex.ts';

type Codex = ReturnType<typeof standInCodex>;

let app: TestApp;
beforeEach(async () => {
  writeDefaultFlows();
  app = await startApp({ systems: ['brain'] });
});

async function turnOn(codex: Codex, params: Record<string, unknown> = {}) {
  const threadId = codexThread();
  await sendToCodex(threadId, 'do it', params);
  codex.begin('turn-1');
  return threadId;
}

/** The message each thing the thread waits for the user on is asked on */
const askedOn = (threadId: IdOf): IdOf[] => (codexState(threadId).pendingRequests ?? []).map((request: any) => request.messageId);
const messageOf = (messageId: IdOf) => chatQueries.messageById(messageId);

/** Answers a message of the thread, and gives the actions the flow ran for it */
async function answer(threadId: IdOf, messageId: IdOf, response: BlockResponse) {
  chatCommands.updateMessageBlockResponse({ messageId, response });
  const run = await app.runFlow('Codex', { event: 'interactive.message.response', data: { threadId, messageId, response } });
  return run.steps.map(actionLabel).filter((label) => label && label !== 'CDX: Route Response');
}

/** What a question block is answered with where the user takes SQLite for the store, and calls it apack */
const sqlite: BlockResponse = { answers: { store: { selected: ['SQLite'] } } };
const apack: BlockResponse = { answers: { name: { selected: [], words: 'apack' } } };

const command = (codex: Codex, id: number, line: string) =>
  codex.ask('item/commandExecution/requestApproval', id, { itemId: `tool-${id}`, command: line });

describe('questions', () => {
  const store = codexQuestion('store', ['SQLite', 'Postgres']);
  const library = { question: 'Which library?' };

  it.each<[string, ReturnType<typeof codexQuestion>[], BlockResponse, Record<string, { answers: string[] }>]>([
    ['an option', [store], { answers: { store: { selected: ['SQLite'] } } }, { store: { answers: ['SQLite'] } }],
    [
      'an option and words of their own beside it',
      [store],
      { answers: { store: { selected: ['Postgres'], words: 'with pgvector' } } },
      { store: { answers: ['Postgres', 'user_note: with pgvector'] } },
    ],
    [
      'words of their own and none of the options',
      [store],
      { answers: { store: { selected: [], words: 'a file' } } },
      { store: { answers: ['None of the above', 'user_note: a file'] } },
    ],
    [
      'words where there are no options',
      [codexQuestion('name')],
      { answers: { name: { selected: [], words: 'apack' } } },
      { name: { answers: ['user_note: apack'] } },
    ],
    [
      'an answer to each, two of them asked in the same words',
      [codexQuestion('fe', ['React', 'Vue'], library), codexQuestion('be', ['Express', 'Koa'], library)],
      { answers: { fe: { selected: ['React'] }, be: { selected: ['Express'] } } },
      { fe: { answers: ['React'] }, be: { answers: ['Express'] } },
    ],
  ])('answered with %s are sent back, and the turn goes on', async (_, questions, response, answers) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.askQuestions(0, questions);
    const [messageId] = askedOn(threadId);

    expect(await answer(threadId, messageId!, response)).toEqual(['CDX: Answer Questions']);

    expect(codex.answered).toEqual([{ requestId: 0, answers }]);
    expect(codexState(threadId)).toMatchObject({ chatState: 'working' });
    expect(askedOn(threadId)).toEqual([]);
    expect(messageOf(messageId!)!.blockResponse).toEqual(response);
    turns.endTurn(threadId);
  });

  it('skipped stop the turn with no answer, which it would have gone on from', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.askQuestions(0, [store]);
    const [messageId] = askedOn(threadId);

    expect(await answer(threadId, messageId!, { cancelled: true })).toEqual(['CDX: Deny Tool']);

    expect(codex.answered).toEqual([]);
    expect(codex.approvals).toEqual([]);
    expect(codex.interrupted).toEqual(['turn-1']);
    expect(codexState(threadId)).toMatchObject({ chatState: 'idle', stopRequested: true });
    expect(messageOf(messageId!)).toMatchObject({ blockResponse: { cancelled: true }, asideText: 'Cancelled — The store' });
    turns.endTurn(threadId);
  });

  it('left unanswered for something else to do are taken back, and stop the turn it follows', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.askQuestions(0, [store]);
    const [messageId] = askedOn(threadId);

    expect(await sendToCodex(threadId, 'never mind, do this')).toEqual({ success: true, queued: true });

    expect(codex.answered).toEqual([]);
    expect(codex.interrupted).toEqual(['turn-1']);
    expect(messageOf(messageId!)!.blockResponse).toEqual({ cancelled: true });
    expect(await answer(threadId, messageId!, sqlite), 'and an answer that comes after all goes nowhere').toEqual([]);
    expect(codex.answered).toEqual([]);
    turns.endTurn(threadId);
  });

  it('answered once the app server is gone say they were not', async () => {
    const codex = standInCodex({
      answerQuestions: () => {
        throw new Error('App-server stdin not writable');
      },
    });
    const threadId = await turnOn(codex);
    codex.askQuestions(0, [store]);
    const [messageId] = askedOn(threadId);

    await answer(threadId, messageId!, sqlite);

    expect(askedOn(threadId)).toEqual([]);
    expect(messageOf(messageId!)).toMatchObject({ blockResponse: { cancelled: true }, asideText: 'Cancelled — The store' });
    turns.endTurn(threadId);
  });

  it('left from a process that is gone are taken back as the next one starts', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.askQuestions(0, [store]);
    const [messageId] = askedOn(threadId);
    // The process ends with its turns, and says nothing of them
    turns.forgetAllTurns();

    await reconcileState({}, services);

    expect(askedOn(threadId)).toEqual([]);
    expect(messageOf(messageId!)).toMatchObject({ blockResponse: { cancelled: true }, asideText: 'Cancelled — The store' });
  });
});

it('a turn that asked something shows as waiting, unless it had its answer by the time the flow says so', async () => {
  const codex = standInCodex();
  const threadId = await turnOn(codex);
  codex.askQuestions(0, [codexQuestion('name')]);
  const paused = () => app.runFlow('Codex', { event: 'cdx.stream.paused', data: codex.brainEvents.at(-1)!.payload });

  await paused();
  expect(codexState(threadId).chatState).toBe('paused');

  await answer(threadId, askedOn(threadId)[0]!, apack);
  await paused();
  expect(codexState(threadId).chatState).toBe('working');
  turns.endTurn(threadId);
});

describe('an answer', () => {
  it('is to what was asked on its own message, whatever else the turn asked beside it', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    command(codex, 0, 'ls');
    command(codex, 1, 'rm -r build');
    codex.askQuestions(2, [codexQuestion('name')]);
    const [ls, rm, name] = askedOn(threadId);

    expect(await answer(threadId, ls!, { approved: true, decision: 'accept' })).toEqual(['CDX: Approve Tool']);

    expect(codex.approvals).toEqual([{ requestId: 0, decision: 'accept' }]);
    expect(askedOn(threadId)).toEqual([rm, name]);
    expect(codexState(threadId).chatState, 'and the turn still waits for the others').toBe('paused');

    await answer(threadId, name!, apack);
    expect(codex.answered).toEqual([{ requestId: 2, answers: { name: { answers: ['user_note: apack'] } } }]);
    await answer(threadId, rm!, { approved: true, decision: 'acceptForSession' });
    expect(codex.approvals).toEqual([
      { requestId: 0, decision: 'accept' },
      { requestId: 1, decision: 'acceptForSession' },
    ]);
    expect(codexState(threadId).chatState).toBe('working');
    turns.endTurn(threadId);
  });

  it('that denies one tool stops the turn, and takes back the rest it asked', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    command(codex, 0, 'ls');
    command(codex, 1, 'rm -r build');
    codex.askQuestions(2, [codexQuestion('name')]);
    const [ls, rm, name] = askedOn(threadId);

    expect(await answer(threadId, rm!, { approved: false, decision: 'decline' })).toEqual(['CDX: Deny Tool']);

    expect(codex.approvals).toEqual([
      { requestId: 1, decision: 'decline' },
      { requestId: 0, decision: 'cancel' },
    ]);
    expect(codex.answered).toEqual([]);
    expect(codex.interrupted).toEqual(['turn-1']);
    expect(askedOn(threadId)).toEqual([]);
    expect([ls, rm, name].map((messageId) => messageOf(messageId!)!.asideText)).toEqual([
      'Cancelled — ls',
      '✗ Denied — rm -r build',
      'Cancelled — The name',
    ]);
    turns.endTurn(threadId);
  });

  it('to something else on the thread allows nothing', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    command(codex, 0, 'rm -r build');
    const { id: another } = chatCommands.addMessage({ threadId, sender: 'assistant', text: 'Which color?' });

    expect(await answer(threadId, another, 'blue')).toEqual([]);

    expect(codex.approvals).toEqual([]);
    expect(askedOn(threadId)).toHaveLength(1);
    turns.endTurn(threadId);
  });

  it.each<[string, BlockResponse]>([
    ['cancelled', { cancelled: true }],
    ['denied', { approved: false, decision: 'decline' }],
    ['given with no decision in it', { approved: true }],
  ])('to a plan that is %s carries nothing out', async (_, response) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, { phase: 'plan' });
    codex.say('item/completed', { item: { type: 'plan', id: 'plan-1', text: '# The plan' } });
    codex.complete('turn-1');
    const [messageId] = askedOn(threadId);

    expect(await answer(threadId, messageId!, response)).toEqual(['CDX: Deny Tool']);

    expect(codex.started).toHaveLength(1);
    expect(askedOn(threadId)).toEqual([]);
    expect(messageOf(messageId!)!.asideText).toBe('✗ Denied — Plan approval');
  });

  it.each<[string, BlockResponse, string, string]>([
    ['approves it', { approved: true, decision: 'accept' }, 'CDX: Approve Tool', 'Implement the plan now'],
    ['says what to change', 'make it shorter', 'CDX: Refine Plan', 'make it shorter'],
  ])('to a plan that %s starts the turn that does so', async (_, response, action, asked) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, { phase: 'plan' });
    codex.say('item/completed', { item: { type: 'plan', id: 'plan-1', text: '# The plan' } });
    codex.complete('turn-1');
    const [messageId] = askedOn(threadId);

    expect(await answer(threadId, messageId!, response)).toEqual([action]);

    expect(codex.started).toHaveLength(2);
    expect(codex.started[1]!.text).toContain(asked);
    expect(askedOn(threadId)).toEqual([]);
    turns.endTurn(threadId);
  });
});
