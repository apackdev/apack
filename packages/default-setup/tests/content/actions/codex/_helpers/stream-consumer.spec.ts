// What a Codex turn leaves on its thread, from what the app server said of it: the reply and its tools, what the user is
// asked, and what the brain is told when it is over
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { services } from '../../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatQueries } from '../../../../../src/features/threads/be/repository/index.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import type { CodexApprovalRequest, CodexFileChange, CodexItem } from '#features/code/be/services/codex/types.ts';
import { action as pauseTurn } from '../../../../../src/content/actions/codex/pause-turn.ts';
import { codexQuestion, codexState, codexThread, sendToCodex, standInCodex, type TurnStatus } from '../../_support/stand-in-codex.ts';

const messages = (threadId: IdOf) => chatQueries.threadData(threadId)!.messages! as any[];
const reply = (threadId: IdOf) => messages(threadId).find((message) => message.context?.agent === 'Codex');
const block = (message: any, type: string) => message.blocks?.find((candidate: any) => candidate.type === type);

/** A turn under way on a thread of its own */
async function turnOn(codex: ReturnType<typeof standInCodex>, state: Record<string, unknown> = {}, params: Record<string, unknown> = {}) {
  const threadId = codexThread(state);
  await sendToCodex(threadId, 'a question', params);
  codex.begin('turn-1');
  return threadId;
}

async function over(codex: ReturnType<typeof standInCodex>, status?: TurnStatus, error?: { message: string }) {
  codex.complete('turn-1', status, error);
  await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));
  return codex.completed()[0]!;
}

const tokens = (inputTokens: number, outputTokens: number, reasoningOutputTokens: number) => ({
  inputTokens,
  outputTokens,
  reasoningOutputTokens,
});

const command = (id: string, ended: Partial<Extract<CodexItem, { type: 'commandExecution' }>> = {}) =>
  ({ type: 'commandExecution', id, command: 'ls', cwd: '/work', status: 'inProgress', ...ended }) as const;

describe('the reply', () => {
  it('holds what the model thought, the tools it used with what each gave, and what it said', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/reasoning/summaryPartAdded', { itemId: 'thought-1', summaryIndex: 0 });
    codex.say('item/reasoning/summaryTextDelta', { itemId: 'thought-1', delta: 'Let me look.' });
    codex.say('item/reasoning/summaryPartAdded', { itemId: 'thought-1', summaryIndex: 1 });
    codex.say('item/reasoning/summaryTextDelta', { itemId: 'thought-1', delta: 'In the folder.' });
    codex.say('item/started', { item: command('tool-1') });
    codex.say('item/completed', { item: command('tool-1', { status: 'completed', exitCode: 0, aggregatedOutput: 'a.txt\n' }) });
    const changes: CodexFileChange[] = [
      { kind: { type: 'update' }, path: 'a.txt' },
      { kind: { type: 'add' }, path: 'b.txt' },
      { kind: { type: 'update', move_path: 'd.txt' }, path: 'c.txt' },
    ];
    codex.say('item/started', { item: { type: 'fileChange', id: 'tool-2', status: 'inProgress', changes } });
    codex.say('item/completed', { item: { type: 'fileChange', id: 'tool-2', status: 'completed', changes } });
    codex.say('item/started', {
      item: { type: 'mcpToolCall', id: 'tool-3', server: 'docs', tool: 'find', arguments: { q: 'x' }, status: 'inProgress' },
    });
    codex.say('item/completed', {
      item: { type: 'mcpToolCall', id: 'tool-3', server: 'docs', tool: 'find', status: 'failed', error: { message: 'no answer' } },
    });
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'First.' });
    codex.say('item/completed', { item: { type: 'agentMessage', id: 'said-1', text: 'First.' } });
    codex.say('item/agentMessage/delta', { itemId: 'said-2', delta: 'Second.' });
    codex.say('item/completed', { item: { type: 'agentMessage', id: 'said-2', text: 'Second.' } });
    codex.say('thread/tokenUsage/updated', { tokenUsage: { total: tokens(1010, 105, 40), last: tokens(6, 3, 1) } });
    codex.say('thread/tokenUsage/updated', { tokenUsage: { total: tokens(1014, 107, 41), last: tokens(4, 2, 1) } });

    const completed = await over(codex);

    expect(reply(threadId)).toMatchObject({ text: 'First.\n\nSecond.', forkable: true, responseTimestamp: expect.any(Number) });
    expect(block(reply(threadId), 'thinking').props).toMatchObject({ content: 'Let me look.\n\nIn the folder.', state: 'done' });
    expect(block(reply(threadId), 'tool-activity').props).toMatchObject({
      state: 'done',
      entries: [
        { id: 'tool-1', tool: 'command', summary: 'ls', status: 'ok', outputSummary: 'a.txt' },
        { id: 'tool-2', tool: 'file_change', summary: 'update: a.txt, add: b.txt, move: c.txt to d.txt', status: 'ok' },
        { id: 'tool-3', tool: 'docs/find', summary: 'find', status: 'error', outputSummary: 'no answer' },
      ],
    });
    expect(completed).toMatchObject({
      threadId,
      text: 'a question',
      hadErrors: false,
      toolCallCount: 3,
      mutatedPaths: ['a.txt', 'b.txt', 'c.txt', 'd.txt'],
      usage: { input: 1014, output: 107, reasoning: 41 },
      tokensBefore: 1106,
    });
    expect(completed.recentTools).toMatchObject([{ name: 'command' }, { name: 'file_change' }, { name: 'docs/find' }]);
  });

  it('holds what the model thought after a tool and after something it said, too', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/reasoning/summaryTextDelta', { itemId: 'thought-1', delta: 'Let me look.' });
    codex.say('item/started', { item: command('tool-1') });
    codex.say('item/reasoning/summaryTextDelta', { itemId: 'thought-2', delta: 'One file.' });
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'It is there.' });
    codex.say('item/reasoning/summaryTextDelta', { itemId: 'thought-3', delta: 'Is it all?' });

    await over(codex);

    expect(block(reply(threadId), 'thinking').props).toMatchObject({ content: 'Let me look.\n\nOne file.\n\nIs it all?', state: 'done' });
  });

  it('says how long the model thought in all, once the message is over', async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    onTestFinished(() => {
      clock.mockRestore();
    });
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    for (const [itemId, ms] of [
      ['thought-1', 2000],
      ['thought-2', 3000],
    ] as const) {
      codex.say('item/reasoning/summaryTextDelta', { itemId, delta: 'Let me look.' });
      now += ms;
      codex.say('item/agentMessage/delta', { itemId: `after-${itemId}`, delta: 'It is there.' });
      now += 60_000;
    }

    await over(codex);

    expect(block(reply(threadId), 'thinking').props).toMatchObject({ label: 'Thought for 5.0s', state: 'done' });
  });

  it('holds a message the model did not stream', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'First.' });
    codex.say('item/completed', { item: { type: 'agentMessage', id: 'said-1', text: 'First.' } });
    codex.say('item/completed', { item: { type: 'agentMessage', id: 'said-2', text: 'All at once.' } });

    await over(codex);

    expect(reply(threadId).text).toBe('First.\n\nAll at once.');
  });

  it('is complete when nothing was said in it', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);

    await over(codex);

    expect(reply(threadId)).toMatchObject({ forkable: true, responseTimestamp: expect.any(Number) });
  });

  it.each<[string, (codex: ReturnType<typeof standInCodex>) => void, TurnStatus, boolean]>([
    [
      'a command fails',
      (codex) => {
        codex.say('item/started', { item: command('tool-1') });
        codex.say('item/completed', { item: command('tool-1', { status: 'completed', exitCode: 1 }) });
      },
      'completed',
      true,
    ],
    ['the server says the turn failed', () => {}, 'failed', true],
    [
      'a review refuses something',
      (codex) => codex.say('item/autoApprovalReview/completed', { review: { status: 'denied' } }),
      'completed',
      true,
    ],
    [
      'the user stopped it, whatever had failed',
      (codex) => codex.say('item/autoApprovalReview/completed', { review: { status: 'denied' } }),
      'interrupted',
      false,
    ],
  ])('is of a turn with errors or without, where %s', async (_, play, status, hadErrors) => {
    const codex = standInCodex();
    await turnOn(codex);
    play(codex);

    expect(await over(codex, status)).toMatchObject({ hadErrors });
  });

  it('says why the turn failed', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);

    expect(await over(codex, 'failed', { message: 'You have reached your usage limit.' })).toMatchObject({ hadErrors: true });

    expect(reply(threadId).text).toBe('⚠️ You have reached your usage limit.');
  });

  it('ends with an error the app server gives up at, saying it after what was said', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'Half of the ans' });

    codex.say('error', { error: { message: 'the model is overloaded' }, willRetry: false, turnId: 'turn-1' });
    await vi.waitFor(() => expect(codex.completed()).toHaveLength(1));

    expect(codex.completed()[0]).toMatchObject({ hadErrors: true });
    expect(reply(threadId).text).toBe('Half of the ans\n\n⚠️ the model is overloaded');
  });

  it('goes on after an error the app server tries again at', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.say('error', { error: { message: 'Reconnecting... 1/5' }, willRetry: true, turnId: 'turn-1' });
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'The answer.' });

    expect(await over(codex)).toMatchObject({ hadErrors: false });
    expect(reply(threadId).text).toBe('The answer.');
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
  const changes = (paths: string[]): CodexItem => ({
    type: 'fileChange',
    id: 'tool-1',
    status: 'inProgress',
    changes: paths.map((path) => ({ path, kind: { type: 'update' } })),
  });

  it.each<[string, CodexItem | undefined, CodexApprovalRequest['method'], Record<string, unknown>, string, string]>([
    [
      'a command',
      undefined,
      'item/commandExecution/requestApproval',
      { command: 'rm a.txt', reason: 'to clean up' },
      'Codex wants to run: `rm a.txt`\n\n**Reason:** to clean up',
      'rm a.txt',
    ],
    [
      'the network',
      undefined,
      'item/commandExecution/requestApproval',
      { networkApprovalContext: { host: 'example.com' } },
      'Codex wants to connect to: `example.com`',
      'example.com',
    ],
    ['a command it does not name', undefined, 'item/commandExecution/requestApproval', {}, 'Codex wants to run a command', 'Command'],
    [
      'the files the change is of',
      changes(['a.txt', 'b.txt']),
      'item/fileChange/requestApproval',
      {},
      'Codex wants to modify: `a.txt`, `b.txt`',
      'a.txt, b.txt',
    ],
    [
      'a change that wants a folder too',
      changes(['a.txt']),
      'item/fileChange/requestApproval',
      { grantRoot: '/work' },
      'Codex wants to modify: `a.txt`, and anything else under `/work`',
      'a.txt',
    ],
    ['a change of files it has not named', undefined, 'item/fileChange/requestApproval', {}, 'Codex wants to modify files', 'File changes'],
  ])('is asked of the user for %s', async (_, item, method, params, text, summary) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    if (item) codex.say('item/started', { item });

    codex.ask(method, 7, { itemId: 'tool-1', ...params });

    const [pending] = codexState(threadId).pendingRequests;
    expect(pending).toMatchObject({ kind: 'approval', requestId: 7, summary });
    expect(messages(threadId).find((message) => message.id === pending.messageId)).toMatchObject({
      text,
      blocks: [{ type: 'approval' }],
    });
    expect(codex.approvals).toEqual([]);
    expect(codex.brainEvents.at(-1)).toEqual({ eventType: 'cdx.stream.paused', payload: { threadId, kind: 'approval' } });
    await over(codex);
  });

  it('is given for the session on a thread whose requests are reviewed for the user', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, { approvalMode: 'auto_review' });

    codex.ask('item/commandExecution/requestApproval', 7, { itemId: 'tool-1', command: 'ls' });

    expect(codex.approvals).toEqual([{ requestId: 7, decision: 'acceptForSession' }]);
    expect(codexState(threadId).pendingRequests).toBeUndefined();
    // Answered already, so there is nothing left on it to press
    expect(messages(threadId).find((message) => block(message, 'approval'))).toMatchObject({
      responseTimestamp: expect.any(Number),
      blockResponse: { approved: true, decision: 'acceptForSession' },
      asideText: '✓ Approved — ls',
    });
    await over(codex);
  });

  it('is withdrawn when the app server is gone before it could be given', async () => {
    const codex = standInCodex({
      respondToApproval: () => {
        throw new Error('App-server stdin not writable');
      },
    });
    const threadId = await turnOn(codex, { approvalMode: 'auto_review' });

    codex.ask('item/commandExecution/requestApproval', 7, { itemId: 'tool-1', command: 'ls' });

    expect(messages(threadId).find((message) => block(message, 'approval'))).toMatchObject({
      responseTimestamp: expect.any(Number),
      blockResponse: { cancelled: true },
      asideText: 'Cancelled — ls',
    });
    await over(codex);
  });
});

describe('what arrives as the user stops the turn', () => {
  it.each([
    ["are the user's to allow", 'user'],
    ['are reviewed for the user', 'auto_review'],
  ])('is refused where it wants a permission, on a thread whose requests %s, and asked of nobody', async (_, approvalMode) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, { approvalMode });
    await pauseTurn({ threadId }, services);

    codex.ask('item/commandExecution/requestApproval', 7, { itemId: 'tool-1', command: 'rm -r build' });

    expect(codex.approvals).toEqual([{ requestId: 7, decision: 'cancel' }]);
    expect(codexState(threadId)).toMatchObject({ chatState: 'idle', stopRequested: true });
    expect(codexState(threadId).pendingRequests).toBeUndefined();
    expect(messages(threadId).filter((message) => block(message, 'approval'))).toEqual([]);
    expect(codex.brainEvents.map(({ eventType }) => eventType)).not.toContain('cdx.stream.paused');
    expect(await over(codex, 'interrupted')).toMatchObject({ stopped: true });
  });

  it('is left without an answer where it is a question, which the turn ends with', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    await pauseTurn({ threadId }, services);

    codex.askQuestions(0, [codexQuestion('store', ['SQLite'])]);
    codex.askQuestions(1, [codexQuestion('password', [], { isSecret: true })]);

    expect(codex.answered).toEqual([]);
    expect(codexState(threadId).pendingRequests).toBeUndefined();
    expect(messages(threadId).filter((message) => block(message, 'question') || message.sender === 'system')).toEqual([]);
    expect(await over(codex, 'interrupted')).toMatchObject({ stopped: true });
  });
});

describe('a question', () => {
  it('is put to the user with its options, and with room for their own words where it takes them', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    const questions = [
      codexQuestion('store', ['SQLite', 'Postgres']),
      codexQuestion('tool', ['Allow', 'Cancel'], { isOther: false }),
      codexQuestion('name', [], { isOther: false }),
    ];

    codex.askQuestions(0, questions);

    const [pending] = codexState(threadId).pendingRequests;
    expect(pending).toMatchObject({ kind: 'questions', requestId: 0, questions });
    const asked = messages(threadId).find((message) => message.id === pending.messageId);
    expect(asked).toMatchObject({ text: 'The store, The tool, The name', autoHide: true });
    expect(block(asked, 'question').props.questions).toEqual([
      {
        id: 'store',
        question: 'Which store?',
        header: 'The store',
        options: [
          { id: 'SQLite', label: 'SQLite', description: 'Take SQLite' },
          { id: 'Postgres', label: 'Postgres', description: 'Take Postgres' },
        ],
        allowCustom: true,
      },
      expect.objectContaining({ question: 'Which tool?', allowCustom: false }),
      // Asked without options, it can only be answered in words
      { id: 'name', question: 'Which name?', header: 'The name', options: [], allowCustom: true },
    ]);
    expect(codex.answered).toEqual([]);
    expect(codex.brainEvents.at(-1)).toEqual({ eventType: 'cdx.stream.paused', payload: { threadId, kind: 'questions' } });
    await over(codex);
  });

  it.each<[string, ReturnType<typeof codexQuestion>[], string[]]>([
    [
      'an answer to be kept secret, which a chat keeps',
      [codexQuestion('store', ['SQLite']), codexQuestion('password', [], { isSecret: true })],
      ["Codex asked for something to be kept secret (The store, The password), which a chat can't do, so it was not given an answer."],
    ],
    ['nothing', [], []],
  ])('is not put to the user where it asks for %s, and the turn goes on without the answer', async (_, questions, said) => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);

    codex.askQuestions(3, questions);

    expect(codex.answered).toEqual([{ requestId: 3, answers: {} }]);
    expect(codexState(threadId).pendingRequests).toBeUndefined();
    expect(messages(threadId).filter((message) => block(message, 'question'))).toEqual([]);
    expect(messages(threadId).flatMap(({ sender, text }) => (sender === 'system' && text.includes('secret') ? [text] : []))).toEqual(said);
    await over(codex);
  });

  it('is taken back when the app server waits for its answer no more, and another it still waits for is not', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex);
    codex.askQuestions(0, [codexQuestion('store', ['SQLite'])]);
    codex.askQuestions(1, [codexQuestion('name')]);
    const [first, second] = codexState(threadId).pendingRequests;

    codex.say('serverRequest/resolved', { requestId: 0 });

    expect(codexState(threadId)).toMatchObject({ pendingRequests: [second], chatState: 'paused' });
    expect(messages(threadId).find((message) => message.id === first.messageId)).toMatchObject({
      blockResponse: { cancelled: true },
      asideText: 'Cancelled — The store',
    });
    codex.say('serverRequest/resolved', { requestId: 1 });
    expect(codexState(threadId).chatState).toBe('working');
    await over(codex);
  });
});

describe('a plan', () => {
  it('is put to the user once the planning turn is over, with the thread free for their answer', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, {}, { phase: 'plan' });
    codex.say('item/completed', { item: { type: 'plan', id: 'plan-1', text: '# The plan' } });

    codex.complete('turn-1');

    const [pending] = codexState(threadId).pendingRequests;
    expect(pending).toMatchObject({ kind: 'plan' });
    expect(messages(threadId).find((message) => message.id === pending.messageId).blocks[0]).toMatchObject({
      type: 'markdown',
      props: { content: '# The plan' },
    });
    expect(reply(threadId).text).toBe('# The plan');
    expect(turns.hasTurn(threadId)).toBe(false);
    expect(codex.completed()).toEqual([]);
  });

  it('is what the app server says it is, whatever was streamed of it', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, {}, { phase: 'plan' });
    codex.say('item/plan/delta', { itemId: 'plan-1', delta: '# The pl' });
    codex.say('item/completed', { item: { type: 'plan', id: 'plan-1', text: '# The whole plan' } });

    codex.complete('turn-1');

    const [pending] = codexState(threadId).pendingRequests;
    expect(messages(threadId).find((message) => message.id === pending.messageId).blocks[0]).toMatchObject({
      props: { content: '# The whole plan' },
    });
  });

  it('is not asked about when a message is already waiting, which goes next', async () => {
    const codex = standInCodex();
    const threadId = await turnOn(codex, {}, { phase: 'plan' });
    codex.say('item/completed', { item: { type: 'plan', id: 'plan-1', text: '# The plan' } });
    await sendToCodex(threadId, 'make it shorter', { phase: 'plan' });

    await over(codex);

    expect(codexState(threadId).pendingRequests).toBeUndefined();
    await vi.waitFor(() => expect(codex.started).toHaveLength(2));
    expect(codex.started[1]!.text).toContain('make it shorter');
    turns.endTurn(threadId);
  });
});
