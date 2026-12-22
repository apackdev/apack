// What a Codex turn leaves on its thread, from what the app server said of it: the reply and its tools, what the user is
// asked, and what the brain is told when it is over
import { describe, expect, it, vi } from 'vitest';
import type { EntityId } from '#generated/services.ts';
import { repository } from '#generated/repository.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { codexState, codexThread, sendToCodex, standInCodex } from '../../_support/stand-in-codex.ts';

const messages = (threadId: EntityId) => repository.chatQueries.threadData(threadId)!.messages! as any[];
const reply = (threadId: EntityId) => messages(threadId).find(message => message.context?.agent === 'Codex');
const block = (message: any, type: string) => message.blocks?.find((candidate: any) => candidate.type === type);

/** A turn under way on a thread of its own */
async function turnOn(codex: ReturnType<typeof standInCodex>, state: Record<string, unknown> = {}, params: Record<string, unknown> = {}) {
  const threadId = codexThread(state);
  await sendToCodex(threadId, 'a question', params);
  codex.begin('turn-1');
  return threadId;
}

async function over(codex: ReturnType<typeof standInCodex>, status?: string) {
  codex.complete('turn-1', status);
  await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));
  return codex.completed()[0]!;
}

describe('the reply', () => {
  it('holds what the model thought, the tools it used with what each gave, and what it said', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/agentMessage/delta', { phase: 'reasoning', delta: 'Let me look.' });
    codex.say('item/started', { item: { type: 'commandExecution', id: 'tool-1', command: 'ls', cwd: '/work' } });
    codex.say('item/commandExecution/delta', { itemId: 'tool-1', delta: 'a.txt' });
    codex.say('item/completed', { item: { type: 'commandExecution', id: 'tool-1', command: 'ls', status: 'completed', exitCode: 0, aggregatedOutput: 'a.txt\n' } });
    codex.say('item/started', { item: { type: 'fileChange', id: 'tool-2' } });
    codex.say('item/completed', { item: { type: 'fileChange', id: 'tool-2', status: 'completed', changes: [{ kind: 'update', path: 'a.txt' }, { kind: 'add', path: 'b.txt' }] } });
    codex.say('item/started', { item: { type: 'mcpToolCall', id: 'tool-3', server: 'docs', tool: 'find', arguments: { q: 'x' } } });
    codex.say('item/completed', { item: { type: 'mcpToolCall', id: 'tool-3', server: 'docs', tool: 'find', status: 'failed', error: { message: 'no answer' } } });
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'First.' });
    codex.say('item/agentMessage/delta', { itemId: 'said-2', delta: 'Second.' });
    codex.say('thread/tokenUsage/updated', { tokenUsage: { inputTokens: 10, outputTokens: 5, reasoningTokens: 2 } });

    const completed = await over(codex);

    expect(reply(threadId)).toMatchObject({ text: 'First.\n\nSecond.', forkable: true, responseTimestamp: expect.any(Number) });
    expect(block(reply(threadId), 'thinking').props).toMatchObject({ content: 'Let me look.', state: 'done' });
    expect(block(reply(threadId), 'tool-activity').props).toMatchObject({ state: 'done', entries: [
      { id: 'tool-1', tool: 'command', summary: 'ls', status: 'ok' },
      { id: 'tool-2', tool: 'file_change', summary: 'update: a.txt, add: b.txt', status: 'ok' },
      { id: 'tool-3', tool: 'docs/find', summary: 'find', status: 'error' },
    ] });
    expect(completed).toMatchObject({ threadId, text: 'a question', hadErrors: false, toolCallCount: 3, mutatedPaths: ['a.txt', 'b.txt'], usage: { input: 10, output: 5, reasoning: 2 } });
    expect(completed.recentTools).toMatchObject([{ name: 'command' }, { name: 'file_change' }, { name: 'docs/find' }]);
  });

  it.each([
    ['a command fails', (codex: ReturnType<typeof standInCodex>) => {
      codex.say('item/started', { item: { type: 'commandExecution', id: 'tool-1', command: 'ls' } });
      codex.say('item/completed', { item: { type: 'commandExecution', id: 'tool-1', command: 'ls', status: 'completed', exitCode: 1 } });
    }, 'completed', true],
    ['the server says the turn failed', () => {}, 'failed', true],
    ['a review refuses something', (codex: ReturnType<typeof standInCodex>) => codex.say('item/autoApprovalReview/completed', { review: { status: 'denied' } }), 'completed', true],
    ['the user stopped it, whatever had failed', (codex: ReturnType<typeof standInCodex>) => codex.say('item/autoApprovalReview/completed', { review: { status: 'denied' } }), 'interrupted', false],
  ])('is of a turn with errors or without, where %s', async (_, play, status, hadErrors) => {
    const codex = standInCodex();
    await turnOn(codex);
    play(codex);

    expect(await over(codex, status)).toMatchObject({ hadErrors });
  });

  it('ends with the app server, saying so', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'Half of the ans' });

    codex.crash('it exited');
    await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));

    expect(codex.completed()[0]).toMatchObject({ hadErrors: true });
    expect(reply(threadId).text).toBe('Half of the ans\n\n--- App-server crashed: it exited ---');
    expect(turns.hasTurn(threadId)).toBe(false);
  });
});

describe('a permission', () => {
  it.each([
    ['a command', 'item/commandExecution/requestApproval', { command: 'rm a.txt', reason: 'to clean up' }, 'Codex wants to run: `rm a.txt`\n\n**Reason:** to clean up', 'rm a.txt'],
    ['changes it lists', 'item/fileChange/requestApproval', { changes: [{ path: 'a.txt' }, 'b.txt'] }, 'Codex wants to modify: `a.txt`, `b.txt`', 'a.txt, b.txt'],
    ['files it lists', 'item/fileChange/requestApproval', { files: ['a.txt', { path: 'b.txt' }] }, 'Codex wants to modify: `a.txt`, `b.txt`', 'a.txt, b.txt'],
    ['one file', 'item/fileChange/requestApproval', { path: 'a.txt' }, 'Codex wants to modify: `a.txt`', 'a.txt'],
    ['changes it does not name', 'item/fileChange/requestApproval', {}, 'Codex wants to modify files', 'File changes'],
  ])('is asked of the user for %s', async (_, method, params, text, summary) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);

    codex.ask(method, 7, params);

    const pending = codexState(threadId).pendingApproval;
    expect(pending).toMatchObject({ requestId: 7, method, summary });
    expect(messages(threadId).find(message => message.id === pending.approvalMessageId)).toMatchObject({ text, blocks: [{ type: 'approval' }] });
    expect(codex.approvals).toEqual([]);
    expect(codex.brainEvents.at(-1)).toEqual({ eventType: 'cdx.stream.paused', payload: { threadId, method, requestId: 7 } });
    await over(codex);
  });

  it('is given for the session on a thread whose requests are reviewed for the user', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, { approvalMode: 'auto_review' });

    codex.ask('item/commandExecution/requestApproval', 7, { command: 'ls' });

    expect(codex.approvals).toEqual([{ requestId: 7, decision: 'acceptForSession' }]);
    expect(codexState(threadId).pendingApproval).toBeUndefined();
    // Answered already, so there is nothing left on it to press
    expect(messages(threadId).find(message => block(message, 'approval'))).toMatchObject({
      responseTimestamp: expect.any(Number), blockResponse: { approved: true, decision: 'acceptForSession' }, asideText: '✓ Approved — ls',
    });
    await over(codex);
  });

  it('is withdrawn when the app server is gone before it could be given', async () => {
    const codex = standInCodex({ respondToApproval: () => { throw new Error('App-server stdin not writable'); } });
    const threadId = await turnOn(codex, { approvalMode: 'auto_review' });

    codex.ask('item/commandExecution/requestApproval', 7, { command: 'ls' });

    expect(messages(threadId).find(message => block(message, 'approval'))).toMatchObject({
      responseTimestamp: expect.any(Number), blockResponse: { cancelled: true }, asideText: 'Cancelled — ls',
    });
    await over(codex);
  });
});

describe('a plan', () => {
  it('is put to the user once the planning turn is over, with the thread free for their answer', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, {}, { phase: 'plan' });
    codex.say('item/plan/delta', { delta: '# The plan' });

    codex.complete('turn-1');

    const pending = codexState(threadId).pendingApproval;
    expect(pending).toMatchObject({ requestId: -1, method: 'plan/approval' });
    expect(messages(threadId).find(message => message.id === pending.approvalMessageId).blocks[0]).toMatchObject({ type: 'markdown', props: { content: '# The plan' } });
    expect(reply(threadId).text).toBe('# The plan');
    expect(turns.hasTurn(threadId)).toBe(false);
    expect(codex.completed()).toEqual([]);
  });

  it('is not asked about when a message is already waiting, which goes next', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, {}, { phase: 'plan' });
    codex.say('item/plan/delta', { delta: '# The plan' });
    await sendToCodex(threadId, 'make it shorter', { phase: 'plan' });

    await over(codex);

    expect(codexState(threadId).pendingApproval).toBeUndefined();
    await vi.waitFor(() => expect(codex.started).toHaveLength(2));
    expect(codex.started[1]!.text).toContain('make it shorter');
    turns.endTurn(threadId);
  });
});
