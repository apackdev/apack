// What a Claude Code turn leaves on its thread, from what the CLI printed: the reply, its thinking and its tools, what
// the user is asked, and what the brain is told when it is over
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { Services } from '../../../../../src/replaced/services.ts';
import { chatQueries } from '../../../../../src/features/threads/be/repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import { killTurn } from '../../../../../src/content/actions/claude-code/_helpers/thread-context.ts';
import { action as pauseTurn } from '../../../../../src/content/actions/claude-code/pause-turn.ts';
import { claudeState, claudeThread, messageOf, sendToClaude, standInClaude, type PlayedTurn } from '../../_support/stand-in-claude.ts';

type StandIn = ReturnType<typeof standInClaude>;

const delta = (value: object) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: value } });
const says = (text: string) => delta({ type: 'text_delta', text });
const thinks = (thinking: string) => delta({ type: 'thinking_delta', thinking });
const uses = (id: string, name: string, input: object, uuid?: string) => ({
  type: 'assistant',
  ...(uuid && { uuid }),
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const answers = (id: string, content: unknown, is_error = false) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] },
});
const asks = (tool_name: string | undefined, input: object = {}, request_id = 'request-1') => ({
  type: 'control_request',
  request_id,
  request: { subtype: 'can_use_tool', tool_name, input },
});
const STARTS_MESSAGE = { type: 'stream_event', event: { type: 'message_start' } };

const replies = (threadId: IdOf) =>
  chatQueries.threadData(threadId)!.messages!.filter((message: any) => message.sender !== 'user') as any[];
const block = (message: any, type: string) => message.blocks?.find((candidate: any) => candidate.type === type);
const tools = (message: any) => block(message, 'tool-activity')?.props;

/** A turn under way on a thread of its own */
async function turnOf(claude: StandIn, state: Record<string, unknown> = {}, params: Record<string, unknown> = {}) {
  const threadId = claudeThread('/work', state);
  const { messageId } = await sendToClaude(threadId, 'a question', params);
  return { threadId, messageId, turn: claude.turns[0]! };
}

async function over(claude: StandIn, turn: PlayedTurn, text?: string) {
  turn.finish(text);
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  return claude.completed()[0]!;
}

describe('the reply', () => {
  it('holds what the model thought, the tools it used with what each gave, and what it said', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say({ type: 'system', subtype: 'init', session_id: 'session-1', model: 'a-model', cwd: '/work' });
    turn.say(thinks('Let me look.'));
    turn.say(uses('tool-1', 'Edit', { file_path: 'a.txt', old_string: 'a', new_string: 'b' }, 'uuid-1'));
    turn.say({ type: 'tool_progress', tool_use_id: 'tool-1', elapsed_time_seconds: 1.5 });
    turn.say(answers('tool-1', [{ type: 'text', text: 'edited' }]));
    turn.say(uses('tool-2', 'Bash', { command: 'ls' }));
    turn.say(answers('tool-2', '<tool_use_error>no such command</tool_use_error>', true));
    turn.say(says('It is '));
    turn.say(says('done.'));

    const completed = await over(claude, turn, 'not this: the reply was streamed');

    const [reply] = replies(threadId);
    expect(reply).toMatchObject({
      text: 'It is done.',
      forkable: true,
      responseTimestamp: expect.any(Number),
      context: { cliUuid: 'uuid-1' },
    });
    expect(block(reply, 'thinking').props).toMatchObject({ content: 'Let me look.', state: 'done' });
    expect(tools(reply)).toMatchObject({
      state: 'error',
      entries: [
        { id: 'tool-1', tool: 'Edit', summary: 'a.txt', status: 'ok', durationMs: 1500, outputSummary: 'edited' },
        { id: 'tool-2', tool: 'Bash', summary: 'ls', status: 'error', outputSummary: 'no such command' },
      ],
    });
    expect(completed).toMatchObject({
      threadId,
      sessionId: 'session-1',
      toolCallCount: 2,
      mutatedFileCount: 1,
      mutatedPaths: ['a.txt'],
      hadErrors: true,
      userText: 'a question',
    });
    expect(claudeState(threadId)).toMatchObject({
      sessionId: 'session-1',
      recentTools: [
        { name: 'Edit', summary: 'a.txt' },
        { name: 'Bash', summary: 'ls' },
      ],
    });
  });

  it.each([
    [
      'a whole message',
      [{ type: 'assistant', message: { content: [{ type: 'text', text: 'All at once' }] } }],
      'and not this',
      'All at once',
    ],
    ['its result alone', [], 'All at once', 'All at once'],
    [
      'two stretches',
      [says('One.'), { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } }, says('Two.')],
      '',
      'One.\nTwo.',
    ],
  ])('is what the CLI said in %s', async (_, lines, result, text) => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    for (const line of lines) turn.say(line);

    await over(claude, turn, result);

    expect(replies(threadId).map((reply) => reply.text)).toEqual([text]);
  });

  it('holds what the model thought after a tool and after something it said, too', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say(thinks('Let me look.'));
    turn.say(uses('tool-1', 'Bash', { command: 'ls' }));
    turn.say(answers('tool-1', 'a.txt'));
    turn.say(thinks('One file.'));
    turn.say(says('It is there.'));
    turn.say(thinks('Is it all?'));

    await over(claude, turn);

    expect(block(replies(threadId)[0], 'thinking').props).toMatchObject({
      content: 'Let me look.\n\nOne file.\n\nIs it all?',
      state: 'done',
    });
  });

  it('says how long the model thought in all, once the message is over', async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    onTestFinished(() => {
      clock.mockRestore();
    });
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    const thought = () => block(replies(threadId)[0], 'thinking')?.props;
    turn.say(thinks('Let me look.'));
    await vi.waitFor(() => expect(thought()).toBeDefined());
    now += 2000;
    turn.say(says('It is there.'));
    await vi.waitFor(() => expect(thought()).toMatchObject({ label: 'Thought for 2.0s', state: 'done' }));
    now += 60_000;
    turn.say(thinks('Is it all?'));
    await vi.waitFor(() => expect(thought().content).toContain('Is it all?'));
    now += 3000;

    await over(claude, turn);

    expect(thought()).toMatchObject({ label: 'Thought for 5.0s', state: 'done' });
  });

  it('is summed up tool by tool when the CLI sums them up', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say(uses('tool-1', 'Read', { file_path: 'a.txt' }));
    turn.say(answers('tool-1', 'x'.repeat(200)));
    await vi.waitFor(() => expect(tools(replies(threadId)[0]).entries[0].outputSummary).toBe(`${'x'.repeat(117)}…`));

    turn.say({ type: 'tool_use_summary', preceding_tool_use_ids: ['tool-1'], summary: 'Read one file' });
    await over(claude, turn, 'done');

    expect(tools(replies(threadId)[0]).entries[0]).toMatchObject({ status: 'ok', outputSummary: 'Read one file' });
  });

  it("gives the user's message the id the CLI kept it under, which its echo of the prompt does not carry", async () => {
    const claude = standInClaude();
    const { threadId, messageId, turn } = await turnOf(claude);
    turn.say({ type: 'user', message: { content: 'a question' } });
    turn.say({ type: 'user', uuid: 'user-uuid', message: { content: 'a question' } });
    turn.say({ type: 'user', uuid: 'a-later-one', message: { content: [] } });

    await over(claude, turn);

    expect(messageOf(threadId, messageId).context).toMatchObject({ cliUuid: 'user-uuid' });
  });

  it('keeps everything said before the user stopped a turn that had fallen silent, whether or not it had been written down yet', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say(says('Half of the ans'));
    turn.fallSilent();
    await new Promise(setImmediate);

    await pauseTurn({ threadId }, services);

    await vi.waitFor(() => expect(replies(threadId)[0].responseTimestamp).toBeTypeOf('number'));
    // Read as the message completes: the writer's own clock would write it a moment later
    expect(replies(threadId)[0].text).toBe('Half of the ans');
  });

  it('says what went wrong when the CLI ends the turn as an error, and starts the next one afresh', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, { sessionId: 'session-0' });
    turn.say({
      type: 'result',
      subtype: 'error_during_execution',
      session_id: 'session-1',
      errors: ['the model is overloaded'],
      modelUsage: { a: { costUSD: 0.25 }, b: { costUSD: 0.5 } },
    });

    await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));

    expect(claude.completed()[0]).toMatchObject({ hadErrors: true, costUsd: 0.75 });
    expect(replies(threadId)[0].text).toBe('⚠️ the model is overloaded');
    expect(claudeState(threadId).sessionId).toBeUndefined();
  });
});

describe('a permission', () => {
  it.each([
    ['the edits of a thread that accepts them', { permissionMode: 'acceptEdits' }, {}, asks('Edit', { file_path: 'a.txt' })],
    [
      'the edits the user accepted for this turn',
      { permissionMode: 'default', autoAcceptEdits: true },
      {},
      asks('Write', { file_path: 'a.txt' }),
    ],
    ['every tool of a thread that asks for nothing', { permissionMode: 'bypassPermissions' }, {}, asks('Bash', { command: 'ls' })],
    ['a plan written while planning', { permissionMode: 'default' }, { phase: 'plan' }, asks('Write', { file_path: '.claude/plans/a.md' })],
    ['a question with nothing in it', { permissionMode: 'default' }, {}, asks('AskUserQuestion', { questions: [] })],
  ])('is given unasked to %s', async (_, state, params, request) => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, state, params);
    turn.say(request);

    await over(claude, turn);

    expect(turn.responses).toEqual([{ requestId: 'request-1', response: { behavior: 'allow', updatedInput: request.request.input } }]);
    expect(replies(threadId)).toHaveLength(1);
  });

  it('is refused for a request that names no tool', async () => {
    const claude = standInClaude();
    const { turn } = await turnOf(claude, { permissionMode: 'bypassPermissions' });
    turn.say(asks(undefined));

    await over(claude, turn);

    expect(turn.responses).toEqual([{ requestId: 'request-1', response: expect.objectContaining({ behavior: 'deny' }) }]);
  });

  it.each([
    [
      'a command',
      { permissionMode: 'acceptEdits' },
      asks('Bash', { command: 'ls' }),
      'Claude Code wants to run Bash',
      ['prompt', 'tool-input', 'approval'],
    ],
    [
      'a plan, whatever the thread accepts',
      { permissionMode: 'bypassPermissions' },
      asks('ExitPlanMode', { plan: '# The plan' }),
      'Claude Code is ready to implement — review the plan and approve.',
      ['markdown', 'prompt', 'approval'],
    ],
    [
      'a question, whatever the thread accepts',
      { permissionMode: 'bypassPermissions' },
      asks('AskUserQuestion', { questions: [{ question: 'Which one?', header: 'Choice', options: [{ label: 'A' }] }] }),
      'Choice',
      undefined,
    ],
  ])('is asked of the user for %s, and what follows is a message of its own', async (_, state, request, text, blocks) => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, state);
    turn.say(says('Before.'));
    turn.say(request);
    await vi.waitFor(() =>
      expect(claude.brainEvents.at(-1)).toMatchObject({
        eventType: 'cc.stream.paused',
        payload: { threadId, toolName: request.request.tool_name },
      }),
    );

    expect(turn.responses).toEqual([]);
    const pending = claudeState(threadId).pendingControlRequest;
    expect(pending).toMatchObject({ requestId: 'request-1', toolName: request.request.tool_name });
    const asked = messageOf(threadId, pending.approvalMessageId);
    expect(asked.text).toBe(text);
    if (blocks) expect(asked.blocks.map((candidate: any) => candidate.type)).toEqual(blocks);

    turn.say(STARTS_MESSAGE);
    turn.say(says('After.'));
    await over(claude, turn);

    expect(
      replies(threadId)
        .filter((reply) => reply.id !== asked.id)
        .map((reply) => reply.text),
    ).toEqual(['Before.', 'After.']);
  });

  it('leaves what the tool then gives with the message that asked, until the CLI starts another', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say(uses('tool-1', 'Bash', { command: 'ls' }));
    turn.say(asks('Bash', { command: 'ls' }));
    await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeDefined());

    turn.say(answers('tool-1', 'a.txt'));
    turn.say(STARTS_MESSAGE);
    turn.say(says('One file.'));
    await over(claude, turn);

    const asking = replies(threadId).find((reply) => tools(reply))!;
    expect(tools(asking).entries).toMatchObject([{ id: 'tool-1', status: 'ok', outputSummary: 'a.txt' }]);
    expect(asking.text).not.toContain('One file.');
  });

  it('is asked for a plan file too once the plan was handed over', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, { permissionMode: 'default' }, { phase: 'plan' });
    turn.say(asks('ExitPlanMode', { plan: '# The plan' }));
    turn.say(asks('Write', { file_path: '.claude/plans/a.md' }, 'request-2'));

    await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest?.requestId).toBe('request-2'));

    expect(turn.responses).toEqual([]);
    await over(claude, turn);
  });

  it('is asked for no more once the CLI takes the request back', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    turn.say(asks('Bash', { command: 'ls' }));
    await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeDefined());

    turn.say({ type: 'control_cancel_request', request_id: 'request-1' });

    await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeUndefined());
    await over(claude, turn);
  });

  it('is not asked for a plan whose turn is ended before the question could be put', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, {}, { phase: 'plan' });
    let readBranch: (branch: string) => void;
    const reading = vi.spyOn(cliService.git, 'readCurrentBranch').mockImplementation(
      () =>
        new Promise((resolve) => {
          readBranch = resolve;
        }),
    );
    onTestFinished(() => {
      reading.mockRestore();
    });
    turn.say(asks('ExitPlanMode', { plan: '# The plan' }));
    await vi.waitFor(() => expect(reading).toHaveBeenCalled());

    killTurn(services, threadId);
    readBranch!('main');

    // The turn's own message is closed once all it was doing is done
    await vi.waitFor(() => expect(replies(threadId)[0].responseTimestamp).toBeDefined());
    expect(replies(threadId)).toHaveLength(1);
    expect(chatQueries.threadData(threadId)!.artifacts!.filter((artifact: any) => artifact.type === 'plan')).toEqual([]);
    expect(claudeState(threadId).pendingControlRequest).toBeUndefined();
    expect(turn.responses).toEqual([]);
  });

  it('writes the plan down to be approved', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude, {}, { phase: 'plan' });
    turn.say(asks('ExitPlanMode', { plan: '# The plan' }));

    await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeDefined());

    const plan = chatQueries.threadData(threadId)!.artifacts!.find((artifact: any) => artifact.type === 'plan') as any;
    expect(plan.content).toMatchObject({ status: 'draft', notes: '# The plan' });
    await over(claude, turn);
  });
});

describe('when the turn is over', () => {
  const context = (percent: number) => `**Model:** a-model\n**Tokens:** ${percent * 2}k / 200k (${percent}%)`;
  const notes = (threadId: IdOf) => replies(threadId).filter((message) => block(message, 'note'));

  it('keeps how full the context is, and says so once for each mark it passes', async () => {
    const claude = standInClaude({ context: context(76) });
    const { threadId, turn } = await turnOf(claude, { alertedThresholds: [25] });

    await over(claude, turn);

    await vi.waitFor(() => expect(notes(threadId)).toHaveLength(1));
    expect(claudeState(threadId)).toMatchObject({
      contextUsage: { percentage: 76, totalTokens: 152_000, maxTokens: 200_000 },
      alertedThresholds: [25, 50, 75],
    });
    expect(block(notes(threadId)[0], 'note').props).toMatchObject({
      variant: 'warning',
      content: 'Context window is 76% full (152.0k / 200.0k tokens).',
    });
  });

  it('says so when the message that waited for it could not be sent', async () => {
    const claude = standInClaude();
    const { threadId, turn } = await turnOf(claude);
    const { messageId } = await sendToClaude(threadId, 'and this');
    mockService<Services, 'action'>('action', { executeIfFound: vi.fn().mockRejectedValue(new Error('the chat is gone')) } as never);

    await over(claude, turn);

    expect(replies(threadId).at(-1).text).toBe("⚠️ Couldn't handle queued message: the chat is gone");
    expect(claudeState(threadId).chatState).toBe('idle');
    expect(messageOf(threadId, messageId).status).not.toBe('queued');
  });
});
