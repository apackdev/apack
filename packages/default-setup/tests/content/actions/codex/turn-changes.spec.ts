// What a Codex turn leaves to be looked at and taken back: its diff artifact, however the turn ended. The files are
// written in a real repository, as the agent's tools and its shell would write them.
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import * as slots from '#features/code/be/services/codex/handle-store.ts';
import { action as denyTool } from '../../../../src/content/actions/codex/deny-tool.ts';
import { action as pauseTurn } from '../../../../src/content/actions/codex/pause-turn.ts';
import { action as turnCompleted } from '../../../../src/content/actions/codex/turn-completed.ts';
import { action as takeBackTurn } from '../../../../src/content/actions/git/take-back-turn.ts';
import { codexState, codexThread, sendToCodex, standInCodex, type TurnStatus } from '../_support/stand-in-codex.ts';
import { diffsOf, linesOf, repositoryFolder } from '../_support/repository-folder.ts';

type Codex = ReturnType<typeof standInCodex>;

/** Has the flow see to every turn that is over, once `turns` are */
async function seenTo(codex: Codex, turns = 1) {
  await vi.waitFor(() => expect(codex.completed()).toHaveLength(turns));
  const seen = [];
  for (const completed of codex.completed()) seen.push(await turnCompleted(completed, services));
  return seen;
}

it('shows what the turn changed, and not what the user had not committed', async () => {
  const codex = standInCodex();
  const folder = await repositoryFolder();
  folder.write('b.txt', 'committed\nmine\n');
  const threadId = codexThread({ cwd: folder.directory });
  await sendToCodex(threadId, 'do it');
  codex.begin('turn-1');

  folder.write('b.txt', "committed\nmine\nthe turn's\n");
  folder.write('made.txt', 'made\n');
  codex.complete('turn-1');
  await seenTo(codex);

  const [diff] = diffsOf(threadId);
  expect(linesOf(diff!.content)).toEqual({ 'b.txt': ["+the turn's"], 'made.txt': ['+made'] });
});

/** A turn waiting for the user to allow it a command, having changed `a.txt` */
async function parkedTurn(codex: Codex, state: Record<string, unknown> = {}) {
  const folder = await repositoryFolder();
  const threadId = codexThread({ cwd: folder.directory, ...state });
  await sendToCodex(threadId, 'do it');
  codex.begin('turn-1');
  codex.write(path.join(folder.directory, 'a.txt'), "the turn's\n");
  // The app server numbers what it asks from 0
  codex.ask('item/commandExecution/requestApproval', 0, { itemId: 'tool-1', command: 'npm test' });
  return { folder, threadId };
}

/** What became of each request put to the user on the thread */
const answers = (threadId: IdOf) =>
  chatQueries
    .threadData(threadId)!
    .messages!.filter((message) => message.blocks?.some((block) => block.type === 'approval'))
    .map((message) => message.blockResponse);

describe('a turn the user stops', () => {
  it.each([
    ['by pausing it', { stop: pauseTurn, told: 'cancel', answer: { cancelled: true } }],
    ['by denying it a tool', { stop: denyTool, told: 'decline', answer: { approved: false, decision: 'decline' } }],
  ])('%s leaves what it had changed by then, to be taken back', async (_, { stop, told, answer }) => {
    const codex = standInCodex();
    const { folder, threadId } = await parkedTurn(codex);

    const [{ messageId }] = codexState(threadId).pendingRequests;

    await stop({ threadId, messageId }, services);

    expect(codex.approvals).toEqual([{ requestId: 0, decision: told }]);
    expect(answers(threadId)).toEqual([answer]);
    expect(codex.interrupted).toEqual(['turn-1']);
    expect(slots.hasTurn(threadId), 'the app server has not stopped it yet').toBe(true);
    codex.complete('turn-1', 'interrupted');
    await seenTo(codex);

    expect(codex.completed()[0]).toMatchObject({ stopped: true, hadErrors: false });
    expect(codexState(threadId).chatState).toBe('idle');
    const [diff] = diffsOf(threadId);
    expect(linesOf(diff!.content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    expect(await takeBackTurn({ artifactId: diff!.id }, services)).toEqual({ success: true });
    expect(folder.read('a.txt')).toBe('committed\n');
  });

  it('by sending it something else leaves what it had changed, and the turn that follows only its own', async () => {
    const codex = standInCodex();
    const { folder, threadId } = await parkedTurn(codex);

    expect(await sendToCodex(threadId, 'no, do this')).toEqual({ success: true, queued: true });

    expect(answers(threadId)).toEqual([{ cancelled: true }]);
    codex.complete('turn-1', 'interrupted');
    await vi.waitFor(() => expect(codex.started).toHaveLength(2));
    expect(codex.started[1]!.text).toContain('no, do this');
    codex.begin('turn-2');
    folder.write('b.txt', "the next turn's\n");
    codex.complete('turn-2');
    await seenTo(codex, 2);
    expect(diffsOf(threadId).map((diff) => linesOf(diff.content))).toEqual([
      { 'a.txt': ['-committed', "+the turn's"] },
      { 'b.txt': ['-committed', "+the next turn's"] },
    ]);
    expect(codex.completed()[1]!.stopped, 'and was not stopped itself').toBeFalsy();
  });

  it.each<[string, TurnStatus]>([
    ['as the app server stops it', 'interrupted'],
    ['though it was over before the app server could stop it', 'completed'],
  ])('is not gone on with %s, whatever the thread is working toward', async (_, status) => {
    const codex = standInCodex();
    const { threadId } = await parkedTurn(codex, { goal: { objective: 'it works', status: 'active' } });

    await pauseTurn({ threadId }, services);
    codex.complete('turn-1', status);

    expect(await seenTo(codex)).toMatchObject([{ shouldContinueGoal: false }]);
    expect(codexState(threadId).chatState).toBe('idle');
  });
});

describe('a turn whose app server dies', () => {
  it('leaves what it had changed by then, to be taken back, and asks nothing more', async () => {
    const codex = standInCodex();
    const { folder, threadId } = await parkedTurn(codex);

    codex.crash('it ran out of memory');
    await seenTo(codex);

    expect(codex.completed()[0]).toMatchObject({ hadErrors: true });
    expect(answers(threadId)).toEqual([{ cancelled: true }]);
    expect(codexState(threadId)).not.toHaveProperty('pendingRequests');
    const [diff] = diffsOf(threadId);
    expect(linesOf(diff!.content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    expect(await takeBackTurn({ artifactId: diff!.id }, services)).toEqual({ success: true });
    expect(folder.read('a.txt')).toBe('committed\n');
  });
});
