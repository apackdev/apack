// What is Claude Code's own: the lines its CLI writes, what its settings allow by themselves, and the files it keeps
// its sessions in
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, posix, sep } from 'node:path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { RunsOn, SessionAt, SessionFolder } from '#features/agents/be/provider.ts';
import { windowIn } from '#features/agents/be/providers/claude-code/context.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { speedOf } from '#features/agents/be/providers/claude-code/models.ts';
import type { PermissionResult, PermissionUpdate, SpeedSaid, ToolRequest } from '#features/agents/be/providers/claude-code/protocol.ts';
import { rulesToRead } from '#features/agents/be/providers/claude-code/rules.ts';
import { summaryOf } from '#features/agents/be/providers/claude-code/tools.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import { revert } from '#features/agents/be/turn-back.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import { writeAnew } from '../../../../_support/shipped-scripts.ts';
import {
  agentsAtWork,
  agentThat,
  inMode,
  leftRunning,
  listener,
  PIXEL,
  PLAIN_SESSION,
  PLAIN_TURN,
  takeTurn,
  toldTo,
  type TunableTurn,
} from '../_support/agents-at-work.ts';
import { chatWith, scope } from '../_support/chats.ts';
import { claudeFilesOf, modelIn, put, tidyIn, tracesIn } from '../_support/named-programs.ts';
import { repositoryAt } from '../_support/repository-folder.ts';

const work = agentsAtWork();
/** Of somebody who waits for the answer */
const { signal } = new AbortController();

const turn = (text: string, over: Parameters<typeof takeTurn>[3] = {}) => takeTurn(claudeCode, work.folder, text, over);
/** One that is over */
async function finished(...given: Parameters<typeof turn>) {
  const heard = await turn(...given);
  await heard.ended;
  return heard;
}
const sessionAt = (ref: string, cwd = work.folder): SessionAt => ({
  ...PLAIN_SESSION,
  ref,
  cwd,
  settings: () => settingsOf(claudeCode.settings),
});

// ─── A CLI that says what a case has it say ──────────────────────────────────

const SAYS_WHAT_IT_IS = {
  type: 'control_response',
  response: { subtype: 'success', request_id: 'initialize', response: { claude_code_version: claudeCode.program.oldest } },
};
const DONE = { type: 'result', subtype: 'success', session_id: 'session-1', result: 'what the result says' };
const isIn = (state: string) => ({ type: 'system', subtype: 'session_state_changed', state });

type Told = { type: string; message?: { content?: unknown }; response?: object; shouldQuery?: boolean; client_composed?: boolean };

/**
 * Has Claude Code be a program that says `lines` once it is told a message, and ends once no more comes. It says what it is
 * before that, and is done with a line above the message before it reads that, and says so. Gives back a way to read what it was told
 */
async function saying(...lines: object[]): Promise<() => Promise<Told[]>> {
  const told = join(work.folder, 'told.jsonl');
  const program = join(work.folder, 'claude.mjs');
  await writeFile(
    program,
    `#!${process.execPath}
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
createInterface({ input: process.stdin })
  .on('line', (line) => {
    appendFileSync(${JSON.stringify(told)}, line + '\\n');
    const { type, uuid, shouldQuery, request } = JSON.parse(line);
    if (request?.subtype === 'initialize') console.log(${JSON.stringify(JSON.stringify(SAYS_WHAT_IT_IS))});
    const over = [{ ...${JSON.stringify(DONE)}, result: '', user_message_uuid: uuid }, ${JSON.stringify(isIn('idle'))}];
    if (type === 'user') for (const said of shouldQuery === false ? over : ${JSON.stringify(lines)}) console.log(JSON.stringify(said));
  })
  .on('close', () => process.exit(0));
`,
    { mode: 0o700 },
  );
  featureSettingsOf('agents').set({ path: ['agents', 'claude-code'], value: { program } });
  return async () =>
    (await readFile(told, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Told);
}

const delta = (value: object) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: value } });
const says = (text: string) => delta({ type: 'text_delta', text });
const STARTS_BLOCK = { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } };
const whole = (text: string, more: object = {}) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] }, ...more });
const uses = (id: string, name: string, input: object) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const answers = (id: string, content: unknown, is_error = false) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] },
});
const asks = (tool_name: string | undefined, input: object = {}, why: Partial<ToolRequest> = {}) => ({
  type: 'control_request',
  request_id: 'request-1',
  request: { subtype: 'can_use_tool', tool_name, input, ...why },
});
const denies = (tool_use_id: string) => ({
  type: 'system',
  subtype: 'permission_denied',
  tool_use_id,
  decision_reason_type: 'rule',
  decision_reason: '\u001b[1mA rule of yours forbids ls\u001b[22m',
});

describe('the reply', () => {
  it.each([
    ['a whole message, where it was not streamed', [whole('All at once')], 'All at once'],
    ['pieces, and not the message they make up as well', [says('In '), says('pieces'), whole('In pieces')], 'In pieces'],
    ['two stretches', [STARTS_BLOCK, says('One.'), STARTS_BLOCK, says('Two.')], 'One.\n\nTwo.'],
    ['its result alone', [], 'what the result says'],
    [
      'the answer, and nothing an agent of its own says',
      [whole('for itself', { parent_tool_use_id: 'tool-1' }), whole('For you')],
      'For you',
    ],
  ])('is what the CLI says as %s', async (_, lines, text) => {
    await saying(...lines, DONE);
    const heard = await turn('a question');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe(text);
  });

  it('has each tool with how long it took and what came of it, or why it did not', async () => {
    await saying(
      uses('tool-1', 'Edit', { file_path: 'a.txt', old_string: 'a', new_string: 'b' }),
      { type: 'tool_progress', tool_use_id: 'tool-1', elapsed_time_seconds: 1.5 },
      answers('tool-1', [{ type: 'text', text: 'edited' }]),
      uses('tool-2', 'Bash', { command: 'ls' }),
      answers('tool-2', '<tool_use_error>no such command</tool_use_error>', true),
      { type: 'tool_use_summary', preceding_tool_use_ids: ['tool-1'], summary: 'Edited one file' },
      DONE,
    );
    const heard = await turn('a question');
    await heard.ended;
    expect(Object.fromEntries(heard.tools)).toMatchObject({
      'tool-1': { tool: 'Edit', summary: 'a.txt', status: 'ok', durationMs: 1500, outputSummary: 'Edited one file' },
      'tool-2': { tool: 'Bash', summary: 'ls', status: 'error', details: { error: 'no such command' } },
    });
    expect(heard.changed).toEqual(['a.txt']);
  });

  it.each<[string, object[]]>([
    ['before', [denies('tool-1'), answers('tool-1', 'Permission to use Bash has been denied.', true)]],
    ['after', [answers('tool-1', 'Permission to use Bash has been denied.', true), denies('tool-1')]],
  ])('has a tool that a rule keeps from it as denied, and why, whether that comes %s what is said to its model', async (_, lines) => {
    await saying(uses('tool-1', 'Bash', { command: 'ls' }), ...lines, DONE);
    const heard = await turn('a question');
    await heard.ended;
    expect(heard.tools.get('tool-1')).toMatchObject({
      status: 'denied',
      outputSummary: 'A rule of yours forbids ls',
      details: { error: 'Permission to use Bash has been denied.' },
    });
  });

  it('is of the message the session keeps, which its echo of the prompt does not name', async () => {
    await saying(
      { type: 'user', message: { content: 'a question' } },
      { type: 'user', uuid: 'kept', message: { content: 'a question' } },
      { type: 'user', uuid: 'later', message: { content: [] } },
      whole('An answer', { uuid: 'reply-1' }),
      DONE,
    );
    const heard = await turn('a question');
    await heard.ended;
    expect(heard.turn).toBe('kept/reply-1');
  });

  it("fails with the CLI's reasons, and with what the turn used by then, on whichever models", async () => {
    const used = (inputTokens: number, costUSD: number) => ({ inputTokens, outputTokens: 1, costUSD });
    await saying(
      { ...DONE, model_usage_since_last_result: { large: used(10, 0.25) } },
      {
        type: 'result',
        subtype: 'error_during_execution',
        errors: ['the model is overloaded'],
        model_usage_since_last_result: { large: used(20, 0.5), small: used(30, 0.125) },
      },
    );
    const heard = await turn('a question');
    expect(await heard.ended).toEqual({ outcome: 'failed', error: 'the model is overloaded' });
    expect(heard.usage).toEqual({ tokens: { input: 60, output: 3, cacheRead: 0, cacheWrite: 0 }, cost: 0.875 });
  });

  it('tells no cost where the CLI names no price for the model', async () => {
    await saying({ ...DONE, model_usage_since_last_result: { own: { inputTokens: 10, outputTokens: 1, costUSD: 0 } } });
    const heard = await turn('a question');
    await heard.ended;
    expect(heard.usage).toEqual({ tokens: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0 } });
  });

  it('fails where the model could not be reached, which the CLI calls a success', async () => {
    await saying(whole('API Error: 529', { message: { model: '<synthetic>', content: [{ type: 'text', text: 'API Error: 529' }] } }), {
      ...DONE,
      is_error: true,
      result: 'API Error: 529',
    });
    const heard = await turn('a question');
    expect(await heard.ended).toEqual({ outcome: 'failed', error: 'API Error: 529' });
    expect(heard.text).toBe('');
  });

  it('fails where the CLI ends and says nothing of how the turn went', async () => {
    const program = join(work.folder, 'claude');
    await writeFile(program, '#!/bin/sh\necho "{}"\n', { mode: 0o700 });
    featureSettingsOf('agents').set({ path: ['agents', 'claude-code'], value: { program } });
    const heard = await turn('a question');
    expect(await heard.ended).toEqual({ outcome: 'failed', error: 'Claude Code ended without a result' });
  });
});

describe('what goes on in the background', () => {
  /** Waits for its model to have said all it has to for now */
  const replied = () =>
    settles(() => expect(work.agents.journal().filter(({ said }) => said?.type === 'result')).toEqual([expect.anything()]));

  it('is an agent of its own, which can ask once the reply is over, and of which its model hears how that went', async () => {
    const heard = await turn(`${agentThat('wait over then run make it then say it is done')} then say started then hear then say finished`);
    await replied();
    expect(heard.text).toBe('started');
    expect([...heard.tools.values()]).toEqual([expect.objectContaining({ kind: 'delegate', status: 'running' })]);

    work.agents.release('over');
    const { id, request } = await heard.asks();
    expect(request).toMatchObject({ kind: 'permission', about: 'make it' });
    heard.running.answer(id, { kind: 'permission', choice: 'allow' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('started\n\nfinished');
    expect([...heard.tools.values()]).toEqual([
      expect.objectContaining({ kind: 'delegate', status: 'ok', details: expect.objectContaining({ output: 'it is done' }) }),
      expect.objectContaining({ kind: 'run', summary: 'make it', status: 'ok' }),
    ]);
  });

  /** Has the time be the spec's by which it is looked at whether a program still works */
  const holdWatches = () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => void vi.useRealTimers());
  };

  it('is a command that it left running, over which its model has more done, and that can be asked about', async () => {
    holdWatches();
    const heard = await turn(`${leftRunning('hold build')} then say started then hear then run make it then say finished`);
    heard.running.answer((await heard.asks()).id, { kind: 'permission', choice: 'allow' });
    await replied();
    expect([...heard.tools.values()]).toEqual([expect.objectContaining({ kind: 'run', summary: 'hold build', status: 'running' })]);

    work.agents.release('build');
    const { id, request } = await heard.asks();
    expect(request).toMatchObject({ kind: 'permission', about: 'make it' });
    // However long whoever is asked takes over it
    vi.advanceTimersByTime(3_600_000);
    heard.running.answer(id, { kind: 'permission', choice: 'allow' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('started\n\nfinished');
    expect([...heard.tools.values()].map(({ status }) => status)).toEqual(['ok', 'ok']);
  });

  it('ends with the turn as its user stops that, and is not looked at any more', async () => {
    holdWatches();
    const heard = await turn(`${leftRunning('hold for-ever')} then say started`);
    heard.running.answer((await heard.asks()).id, { kind: 'permission', choice: 'allow' });
    await settles(() => expect(vi.getTimerCount()).toBe(1));
    heard.running.stop();
    expect(await heard.ended).toEqual({ outcome: 'stopped' });
    expect([...heard.tools.values()]).toEqual([expect.objectContaining({ summary: 'hold for-ever', status: 'stopped' })]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is a server, which nobody waits for: the turn is over once that does nothing any more, and it is ended', async () => {
    holdWatches();
    const heard = await turn(`${leftRunning('hold for-ever')} then say started`);
    heard.running.answer((await heard.asks()).id, { kind: 'permission', choice: 'allow' });
    await replied();
    let isOver = false;
    void heard.ended.then(() => (isOver = true));
    await settles(() => {
      // By when it is looked at once more
      vi.advanceTimersByTime(5_000);
      expect(isOver).toBe(true);
    });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('started');
    expect([...heard.tools.values()]).toEqual([expect.objectContaining({ summary: 'hold for-ever', status: 'stopped' })]);
  });

  it('is an agent whose report stands in its row, however long it is, and none of what it said before', async () => {
    await put({ [join(work.folder, 'a.txt')]: 'The first words' });
    const report = 'words '.repeat(20_000).trim();
    const heard = await finished(`${agentThat(`say one then read a.txt then say ${report}`)} then say done`);
    const [agent] = heard.tools.values();
    expect(agent).toMatchObject({ kind: 'delegate', status: 'ok', details: { output: report } });
    expect(heard.text).not.toContain('words');
  });

  it.each([
    ['failed', { status: 'error', details: { error: 'What came of it' } }],
    ['stopped', { status: 'stopped', details: { output: 'What came of it' } }],
  ])('has the tool that began it be as it ended: %s', async (status, row) => {
    const answer = answers('tool-1', 'It goes on');
    const [started, over] = [
      { type: 'system', subtype: 'task_started', tool_use_id: 'tool-1', is_backgrounded: true },
      { type: 'system', subtype: 'task_notification', tool_use_id: 'tool-1', status, summary: 'What came of it' },
    ];
    const said = { type: 'assistant', parent_tool_use_id: 'tool-1', message: { content: [{ type: 'text', text: 'I look first' }] } };
    await saying(uses('tool-1', 'Agent', { description: 'A step' }), started, answer, said, over, DONE);
    const heard = await finished('a question');
    expect(heard.states).toEqual(['running', row.status]);
    expect(heard.tools.get('tool-1')).toMatchObject(row);
    expect(heard.tools.get('tool-1')!.details).not.toMatchObject({ output: 'It goes on' });
  });

  it('is a workflow, of which it does not say that it goes on in the background', async () => {
    const started = { type: 'system', subtype: 'task_started', tool_use_id: 'tool-1', task_type: 'local_workflow' };
    const over = { type: 'system', subtype: 'task_notification', tool_use_id: 'tool-1', status: 'failed', summary: 'What came of it' };
    await saying(uses('tool-1', 'Workflow', { name: 'sweep' }), started, answers('tool-1', 'It was launched'), over, DONE);
    const heard = await finished('a question');
    expect(heard.states).toEqual(['running', 'error']);
    expect(heard.tools.get('tool-1')).toMatchObject({ summary: 'sweep', details: { error: 'What came of it' } });
  });

  it('has no tool that is waited for be as that ended: it has an answer of its own', async () => {
    const [started, over] = [
      { type: 'system', subtype: 'task_started', tool_use_id: 'tool-1', is_backgrounded: false },
      { type: 'system', subtype: 'task_notification', tool_use_id: 'tool-1', status: 'completed', summary: 'In short' },
    ];
    await saying(uses('tool-1', 'Agent', { description: 'A step' }), started, answers('tool-1', 'All of it'), over, DONE);
    const heard = await finished('a question');
    expect(heard.tools.get('tool-1')).toMatchObject({ status: 'ok', details: { output: 'All of it' } });
  });

  it('is not waited for where it is no work of its own', async () => {
    const tasks = [{ task_id: 'watch-1', task_type: 'local_bash', ambient: true }];
    const changed = { type: 'system', subtype: 'background_tasks_changed', tasks };
    await saying(isIn('running'), changed, whole('done'), DONE, isIn('idle'));
    expect((await finished('a question')).text).toBe('done');
  });

  it('is no longer heard of where its user has it say nothing of what it does: the turn is over with the reply', async () => {
    const env = { CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '0' };
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { env } });
    // Not with the line above the message, which has a result of its own: what it asks after that is answered
    const heard = await turn('run make it then say done', { history: 'Someone said: tides', settings: { permissionMode: 'default' } });
    heard.running.answer((await heard.asks()).id, { kind: 'permission', choice: 'allow' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('done');
  });
});

describe('why nothing comes for now', () => {
  const again = (more: object = {}) => ({ type: 'system', subtype: 'api_retry', retry_delay_ms: 30_000, error_status: 529, ...more });

  it('is said with when it asks its model again', async () => {
    await saying(again(), DONE);
    const before = Date.now();
    const [delay] = (await finished('a question')).delays;
    expect(delay).toEqual({ kind: 'retry', status: 529, at: expect.any(Number) });
    const { at } = delay as { at: number };
    expect(at).toBeGreaterThanOrEqual(before + 30_000);
    expect(at).toBeLessThanOrEqual(Date.now() + 30_000);
  });

  it.each([
    ['by the name that the CLI has for it', { rate_limit_type: 'seven_day' }, { which: 'weekly limit' }],
    ['without a name where it has none that is known here', { rate_limit_type: 'a_new_one' }, {}],
    ['without a name where it says none', {}, {}],
  ])('is a limit of the plan where it waits for that, %s', async (_, limit, named) => {
    await saying(again({ error_status: 429, usage_limit: { resets_at: 1_900_000_000, ...limit } }), DONE);
    expect((await finished('a question')).delays).toEqual([{ kind: 'limit', ...named, until: 1_900_000_000_000 }]);
  });

  it.each([
    ['begins to answer', { type: 'stream_event', event: { type: 'message_start' } }],
    ['answers an agent that it started', whole('for itself', { parent_tool_use_id: 'tool-1' })],
  ])('is over once its model %s, though that shows the user nothing', async (_, line) => {
    await saying(again(), line, DONE);
    expect((await finished('a question')).delays).toEqual([expect.anything(), undefined]);
  });

  it('stays as it was said where its mode is changed meanwhile, which it says with no status', async () => {
    await saying(again(), { type: 'system', subtype: 'status', status: null, permissionMode: 'acceptEdits' }, DONE);
    expect((await finished('a question')).delays).toEqual([expect.objectContaining({ kind: 'retry' })]);
  });

  it('is nothing where it only asks its model, which leaves what was said before', async () => {
    const requesting = { type: 'system', subtype: 'status', status: 'requesting' };
    await saying(requesting, again(), requesting, DONE);
    expect((await finished('a question')).delays).toEqual([expect.objectContaining({ kind: 'retry' })]);
  });
});

it.each([
  ['its file', { file_path: 'a.txt', content: 'words' }, 'a.txt'],
  ['its command', { command: 'make it', description: 'Makes it' }, 'make it'],
  ['the page it fetches', { url: 'https://example.com', prompt: 'What does it say?' }, 'https://example.com'],
  ['what it hands on', { description: 'Find the caller', prompt: 'Look for …' }, 'Find the caller'],
  ['the names of its fields', { left: 1, right: 2 }, 'left, right'],
])('a tool is told by %s', (_, input, line) => {
  expect(summaryOf(input)).toBe(line);
});

/** Approves the plan it asks about, to be carried out in the mode of that id */
async function approve(heard: TunableTurn, mode: string): Promise<void> {
  const { id } = await heard.asks();
  heard.set(inMode(claudeCode, mode));
  heard.running.answer(id, { kind: 'plan', decision: 'approve' });
}

const answered = async (told: () => Promise<Told[]>) =>
  (await told()).filter(({ type }) => type === 'control_response').map(({ response }) => response);

describe('a permission', () => {
  it.each([
    ['the plan it writes down while it plans', 'plan', asks('Write', { file_path: '/me/.claude/plans/a.md' })],
    ['a question with nothing in it', 'ask', asks('AskUserQuestion', { questions: [] })],
  ])('is given unasked to %s', async (_, mode, request) => {
    const told = await saying(request, DONE);
    const heard = await turn('a question', { settings: inMode(claudeCode, mode) });
    await heard.ended;
    expect(await answered(told)).toEqual([
      { subtype: 'success', request_id: 'request-1', response: { behavior: 'allow', updatedInput: request.request.input } },
    ]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it.each([
    ['a file while it plans', 'plan', asks('Write', { file_path: 'a.md' }), 'permission'],
    ['a file that only looks like its plan', 'plan', asks('Write', { file_path: '/me/.claude/plans/../settings.md' }), 'permission'],
    ['a plan file where it does not plan', 'ask', asks('Write', { file_path: '/me/.claude/plans/a.md' }), 'permission'],
    ['an edit it asks about where the session takes edits', 'edits', asks('Edit', { file_path: 'a.txt' }), 'permission'],
    ['a command it asks about where the session allows everything', 'everything', asks('Bash', { command: 'ls' }), 'permission'],
    ['a plan, whatever the session allows', 'everything', asks('ExitPlanMode', { plan: '# It' }), 'plan'],
    [
      'a question, whatever the session allows',
      'everything',
      asks('AskUserQuestion', { questions: [{ question: 'Which one?', options: [{ label: 'A' }] }] }),
      'question',
    ],
  ])('is asked of the user for %s', async (_, mode, request, kind) => {
    await saying(request);
    const heard = await turn('a question', { settings: inMode(claudeCode, mode) });
    expect((await heard.asks()).request.kind).toBe(kind);
    heard.running.stop();
    await heard.ended;
  });

  it('is refused by name for what the app knows nothing of', async () => {
    const told = await saying(asks(undefined), { type: 'control_request', request_id: 'request-2', request: { subtype: 'hook' } }, DONE);
    await (
      await turn('a question', { settings: { permissionMode: 'bypassPermissions' } })
    ).ended;
    expect(await answered(told)).toEqual([
      { subtype: 'error', request_id: 'request-1', error: 'apack does not answer can_use_tool' },
      { subtype: 'error', request_id: 'request-2', error: 'apack does not answer hook' },
    ]);
  });

  const EDIT = { file_path: '/work/a.txt' };
  const [allow, allowEdits, deny] = [
    { id: 'allow', allows: true },
    { id: 'allow-edits', allows: true, settings: { permissionMode: 'acceptEdits' } },
    { id: 'deny', allows: false },
  ];
  it.each<[why: string, Partial<ToolRequest>, asked: object]>([
    [
      'nothing, as it does for an edit in its folder, by which every edit can be allowed with it',
      {},
      { title: 'Claude Code wants to use Edit', bySettings: true, choices: [allow, allowEdits, deny] },
    ],
    [
      'where the file is, in the colors of a terminal',
      { decision_reason_type: 'workingDir', decision_reason: '\u001b[1m/work\u001b[22m is outside its folders\n' },
      { reason: '/work is outside its folders', bySettings: true, choices: [allow, deny] },
    ],
    ['a rule of the user s', { decision_reason_type: 'rule' }, { choices: [allow, deny] }],
    ['a hook of the user s', { decision_reason_type: 'hook' }, { choices: [allow, deny] }],
    ['that only a person can go on with it', { requires_user_interaction: true }, { choices: [allow, allowEdits, deny] }],
    ['that no is to be nearest', { decision_reason_type: 'safetyCheck', default_to_no: true }, { choices: [deny, allow] }],
    ['that it is not to be allowed for good', { suppress_always_allow_rule: true }, { choices: [deny, allow, allowEdits] }],
    ['an agent of its own', { agent_id: 'agent-1' }, { title: 'An agent Claude Code started wants to use Edit', bySettings: true }],
  ])('is asked for with why it has to: %s', async (_, why, asked) => {
    await saying(asks('Edit', EDIT, why));
    const heard = await turn('a question', { settings: { permissionMode: 'default' } });
    const { request } = await heard.asks();
    expect(request).toMatchObject({ about: '/work/a.txt', tool: 'Edit', ...asked });
    expect('bySettings' in request).toBe('bySettings' in asked);
    expect('reason' in request).toBe('reason' in asked);
    heard.running.stop();
    await heard.ended;
  });

  it('for every edit is offered where the session takes none unasked, and it does not plan', async () => {
    for (const over of [{ settings: inMode(claudeCode, 'edits') }, { settings: inMode(claudeCode, 'plan') }]) {
      await saying(asks('Edit', EDIT, { decision_reason_type: 'mode' }));
      const heard = await turn('a question', over);
      expect((await heard.asks()).request).toMatchObject({ choices: [allow, deny] });
      heard.running.stop();
      await heard.ended;
    }
  });

  it('is asked for what the mode does not cover: an edit of what git runs, or outside the folder, and what may not come back', async () => {
    const edits = await turn('write notes.txt words then write .git/hooks/pre-commit words then write ../outside.txt words');
    const hook = await edits.asks();
    expect(hook.request).toMatchObject({ about: join(work.folder, '.git/hooks/pre-commit') });
    edits.running.answer(hook.id, { kind: 'permission', choice: 'allow' });
    expect((await edits.asks()).request).toMatchObject({ about: join(work.folder, '../outside.txt') });
    edits.running.stop();
    await edits.ended;

    const { grave } = work.agents;
    const free = await turn(`run ls then run ${grave}`, { settings: { permissionMode: 'bypassPermissions' } });
    // No is nearest to hand
    expect((await free.asks()).request).toMatchObject({ about: grave, choices: [deny, allow] });
    free.running.stop();
    await free.ended;
  });

  it('says whether its settings alone have it ask', async () => {
    const outside = join(dirname(work.folder), 'notes.txt');
    await writeFile(outside, 'words');
    const byThem = ['make it', 'sleep 1; make two', join(work.folder, 'a.txt'), outside, `${outside}.md`, 'https://example.com/a'];
    const all = [...byThem, join(work.folder, '.git/hooks/pre-commit'), work.agents.grave];
    const [make, parts, write, read, elsewhere, site, hook, grave] = all;
    const heard = await turn(
      `run ${make} then run ${parts} then write ${write} a then read ${read} then write ${elsewhere} b then fetch ${site} then write ${hook} c then run ${grave}`,
      { settings: { permissionMode: 'default' } },
    );
    for (const about of all) {
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about });
      expect([about, 'bySettings' in request]).toEqual([about, byThem.includes(about)]);
      if (about !== grave) heard.running.answer(id, { kind: 'permission', choice: 'allow' });
    }
    heard.running.stop();
    await heard.ended;
  });

  it('is asked for a plan file too once the plan is approved', async () => {
    const heard = await turn('plan a house then write .claude/plans/house.md a house', { settings: inMode(claudeCode, 'plan') });
    await approve(heard, 'ask');
    expect((await heard.asks()).request).toMatchObject({ kind: 'permission', tool: 'Write' });
    heard.running.stop();
    await heard.ended;
  });
});

describe('what it is allowed for good', () => {
  const rules = (behavior: 'allow' | 'deny', ...of: Array<[tool: string, what?: string]>): PermissionUpdate => ({
    type: 'addRules',
    rules: of.map(([toolName, ruleContent]) => ({ toolName, ...(ruleContent !== undefined && { ruleContent }) })),
    behavior,
    destination: 'localSettings',
  });
  const SITE = rules('allow', ['WebFetch', 'domain:example.com'], ['WebSearch']);
  const FOLDER: PermissionUpdate = { type: 'addDirectories', directories: ['/else'], destination: 'userSettings' };
  const MODE: PermissionUpdate = { type: 'setMode', mode: 'acceptEdits', destination: 'session' };
  /** The settings that each of its processes was started with */
  const givenAtStart = () =>
    work.agents.journal().flatMap(({ args = [] }) => {
      const at = args.indexOf('--settings');
      return args.includes('--print') ? [at < 0 ? undefined : (JSON.parse(args[at + 1]) as object)] : [];
    });

  it('is what it suggests with what it asks, for the thread and in none of its own settings', async () => {
    const told = await saying(asks('WebFetch', { url: 'https://example.com' }, { permission_suggestions: [SITE, FOLDER, MODE] }), DONE);
    const heard = await turn('a question');
    const { id, request } = await heard.asks();
    expect(request).toMatchObject({
      choices: [
        { id: 'allow' },
        {
          id: 'allow-session',
          label: 'Allow for session',
          allows: true,
          grants: { allowedTools: ['WebFetch(domain:example.com)', 'WebSearch'], addDirs: ['/else'] },
        },
        { id: 'deny' },
      ],
    });
    heard.running.answer(id, { kind: 'permission', choice: 'allow-session' });
    await heard.ended;
    const kept = [SITE, FOLDER].map((update) => ({ ...update, destination: 'session' }));
    expect(await answered(told)).toMatchObject([{ response: { behavior: 'allow', updatedPermissions: kept } }]);
  });

  it.each<[what: string, Partial<ToolRequest>]>([
    ['it suggests nothing', {}],
    ['it suggests another mode, which is the thread s to set', { permission_suggestions: [MODE] }],
    ['it suggests to keep it from something', { permission_suggestions: [rules('deny', ['WebFetch'])] }],
    ['it is to be allowed once and no more', { permission_suggestions: [SITE], suppress_always_allow_rule: true }],
  ])('is nothing where %s', async (_, why) => {
    const told = await saying(asks('WebFetch', { url: 'https://example.com' }, why), DONE);
    const heard = await turn('a question');
    const { id, request } = await heard.asks();
    expect(request.kind === 'permission' && request.choices.map((choice) => choice.id).toSorted()).toEqual(['allow', 'deny']);
    // As one that was given before the app was restarted
    heard.running.answer(id, { kind: 'permission', choice: 'allow-session' });
    await heard.ended;
    expect(await answered(told)).toMatchObject([{ response: { behavior: 'allow' } }]);
    expect(JSON.stringify(await answered(told))).not.toContain('updatedPermissions');
  });

  it('is told to each process as it is started, with the files the user attached', async () => {
    const attached = join(work.folder, 'notes.txt');
    await finished('say one');
    await finished('say two', { allowedTools: ['WebFetch(domain:example.com)'], files: [attached] });
    const read = `Read(/${attached.replace(/^([A-Z]):/i, (_, drive: string) => `/${drive.toLowerCase()}`).replaceAll(sep, '/')})`;
    expect(givenAtStart()).toEqual([undefined, { permissions: { allow: ['WebFetch(domain:example.com)', read] } }]);
  });

  it('is not asked about: neither what was allowed since, nor what it was told of as it was started', async () => {
    const outside = (name: string) => join(dirname(work.folder), 'outside', name);
    await mkdir(outside(''));
    await writeFile(outside('notes.txt'), 'words');
    const [site, notes] = ['fetch https://example.com/a', `read ${outside('notes.txt')}`];
    const writes = `write ${outside('a.txt')} one then write ${outside('b.txt')} two`;
    const heard = await turn(`${site} then ${site} then ${notes} then ${notes} then ${writes} then say done`);
    for (const about of ['https://example.com/a', outside('notes.txt'), outside('a.txt')]) {
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about });
      heard.running.answer(id, { kind: 'permission', choice: 'allow-session' });
    }
    expect(await heard.ended).toEqual({ outcome: 'done' });
    await expect(heard.asks()).rejects.toThrow('asked nothing');

    const next = await finished(`${site} then say done`, { allowedTools: ['WebFetch(domain:example.com)'] });
    expect(next.text).toBe('done');
    await expect(next.asks()).rejects.toThrow('asked nothing');
  });

  it.runIf(posix.sep === sep)(
    'is a file by its path, as a pattern has it that means no other, and by the one that links lead to',
    async () => {
      const file = join(work.folder, 'a [b] * (c).txt');
      const link = join(work.folder, 'link.txt');
      await writeFile(file, '');
      await symlink(file, link);
      // First as the pattern of this file alone, and that as the text of a rule
      const pattern = `Read(/${work.folder}/${String.raw`a \\[b\\] \\* \(c\).txt`})`;
      expect(await rulesToRead(file)).toEqual([pattern]);
      expect(await rulesToRead(link)).toEqual([`Read(/${link})`, pattern]);
      expect(await rulesToRead('/gone/it.txt')).toEqual(['Read(//gone/it.txt)']);
    },
  );
});

describe('a folder that is not trusted', () => {
  /** What the folder's files and its user's own settings have run. Each leaves its name */
  async function programs() {
    const traces = await tracesIn(join(dirname(work.folder), 'ran'));
    await put({
      ...claudeFilesOf('theirs', work.folder, traces),
      [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: { SessionStart: traces.hook('own') } },
    });
    return traces;
  }

  it('leaves its user what they set themselves: their own hooks, and what the thread was allowed', async () => {
    const { ran } = await programs();
    const heard = await turn('run make it then say done', { trustsRepository: false, allowedTools: ['Bash(make it *)'] });
    await expect(heard.asks()).rejects.toThrow('The turn ended and asked nothing more');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(await ran()).toEqual(['own']);
  });

  it('runs nothing for what is no turn, nor does its user, who has hooks for turns', async () => {
    const { ran } = await programs();
    const cwd = work.folder;
    const { ref, turn: message } = await finished('write notes.txt words');
    expect(await ran()).toEqual(['local-theirs', 'own', 'server-theirs', 'shared-theirs']);

    const asked = async (trustsRepository: boolean) => {
      const session = { ...sessionAt(ref, cwd), trustsRepository };
      await claudeCode.readWindow!(session, signal);
      const read = await ran();
      await claudeCode.rewindFiles!(session, message);
      const rewound = await ran();
      await claudeCode.skillsIn(session, signal);
      await claudeCode.modelsIn(session, signal);
      await claudeCode.commands.agents.run([], session, signal);
      return { read, rewound, listed: await ran() };
    };
    expect(await asked(true)).toEqual({ read: ['server-theirs'], rewound: ['server-theirs'], listed: [] });
    expect(await asked(false)).toEqual({ read: [], rewound: [], listed: [] });
    work.agents.answerOneShotsWith('done');
    expect(await claudeCode.ask({ system: 'Write one line', text: 'What changed?', cwd })).toBe('done');
    expect(await ran()).toEqual([]);
  });
});

/** What it was told as its user's, in all */
const saidToIt = () => work.agents.journal().flatMap(({ told }) => (told?.type === 'user' ? [told as Told] : []));

describe('what it is told that its user did not type', () => {
  it('names no file that it is to read, and the words of its user below it do', async () => {
    await put({ [join(work.folder, 'secret.txt')]: 'hunter2', [join(work.folder, 'notes.txt')]: 'words' });
    const [words, others] = ['look @notes.txt', 'Someone said: @secret.txt'];
    const typed = await finished(words);
    expect(typed.text).toBe('I was shown: notes.txt');
    expect((await finished(words, { composed: true })).text).toBe('I was shown: nothing');
    for (const over of [{ history: others }, { attached: others }, { ref: typed.ref, unheard: others }]) {
      expect((await finished(words, over)).text).toBe('I was shown: notes.txt');
    }
  });

  it('is said to be so only where it could name one, or call something', async () => {
    await finished('say hello', { composed: true, history: 'Someone said: hello' });
    await finished('say hello', { attached: 'Mail me @ home' });
    await finished('/tidy hello', { composed: true, history: 'Someone said: hello' });
    expect(saidToIt().map((line) => line.client_composed === true)).toEqual([false, false, true, false, false, true]);
  });

  it('has its input kept open though it is done with that before it reads the message: it may ask about what that says', async () => {
    const told = await saying(isIn('running'), asks('Bash', { command: 'ls' }));
    const heard = await turn('a question', { attached: 'A page', settings: { permissionMode: 'default' } });
    heard.running.answer((await heard.asks()).id, { kind: 'permission', choice: 'allow' });
    await settles(async () => expect(await answered(told)).toHaveLength(1));
    heard.running.stop();
    await heard.ended;
  });

  it('is a picture alone where there is nothing else: the API of its model refuses a text that says nothing', async () => {
    const heard = await finished('look', { images: [{ mimeType: 'image/png', data: PIXEL }] });
    expect(heard.text).toBe('I was shown: image/png of 70 bytes');
    expect(saidToIt()[0].message?.content).toEqual([expect.objectContaining({ type: 'image' })]);
  });

  it('is the message itself where they type nothing', async () => {
    const heard = await finished('', { history: 'Someone said: tides', attached: 'say done' });
    expect(heard.text).toBe('done');
    expect(saidToIt().map(({ shouldQuery, message }) => [shouldQuery, message?.content])).toEqual([
      [undefined, 'Someone said: tides\n\nsay done'],
    ]);
  });
});

describe('a skill of the folder', () => {
  beforeEach(() => put(tidyIn(work.folder)));

  it('is none where the folder is not trusted, and its name is words', async () => {
    expect((await finished('/tidy say done', { trustsRepository: false })).text).toBe('I heard: /tidy say done');
  });

  it('is what a turn is called by, and not what stands above it, so its files are put back as those of any', async () => {
    const file = join(work.folder, 'notes.txt');
    await writeFile(file, 'before');
    const { ref, turn: message } = await finished('/tidy write notes.txt after', { history: 'Someone said: tides' });
    expect(await readFile(file, 'utf8')).toBe('after\n');
    await claudeCode.rewindFiles!(sessionAt(ref), message);
    expect(await readFile(file, 'utf8')).toBe('before');
  });

  it('is told as it was called where its session is read', async () => {
    const { ref, turn: message } = await finished('/tidy say done with it', { history: 'Someone said: tides' });
    await finished('say more', { ref });
    expect((await claudeCode.sessions.read(ref))?.turns).toMatchObject([
      { ref: message, user: 'Someone said: tides\n\n/tidy say done with it', reply: 'done with it' },
      { user: 'say more', reply: 'more' },
    ]);
    expect(await claudeCode.sessions.list({ cwd: work.folder, limit: 1 })).toMatchObject([{ title: '/tidy say done with it' }]);
  });
});

describe('a folder that is added', () => {
  it.each([
    ['is as good as the one it works in, with the skills there', false, 'done'],
    ['is as good as that for its files alone, where it may not go by more', true, 'I heard: /tidy say done'],
  ])('%s', async (_, isForFiles, answer) => {
    const beside = join(dirname(work.folder), 'beside');
    await put({ ...tidyIn(beside), [join(beside, 'notes.txt')]: 'words' });
    const given = { addDirs: [beside], filesAlone: isForFiles ? [beside] : [], settings: { permissionMode: 'acceptEdits' } };
    const heard = await finished(`read ${join(beside, 'notes.txt')} then write ${join(beside, 'a.txt')} words then say done`, given);
    expect(heard.text).toBe('done');
    await expect(heard.asks()).rejects.toThrow('asked nothing');
    expect(await readFile(join(beside, 'a.txt'), 'utf8')).toBe('words\n');
    expect((await finished('/tidy say done', given)).text).toBe(answer);
  });
});

describe('what it has of its own', () => {
  const here = (over: Partial<SessionFolder> = {}): SessionFolder => ({ cwd: work.folder, ...PLAIN_SESSION, ...over });
  const namesIn = async (folder?: SessionFolder) => (await claudeCode.skillsIn(folder, signal)).skills.map(({ name }) => name);
  const agentsIn = (folder?: SessionFolder) => claudeCode.commands.agents.run([], folder, signal);
  const LEFT_OUT = "This folder isn't trusted, so nothing of its own is listed, or of one that was added.";

  it('is also what the folder has for it, and what one beside that does, where it is trusted, and says so where it is not', async () => {
    const beside = join(dirname(work.folder), 'beside');
    const traces = await tracesIn(join(dirname(work.folder), 'ran'));
    await put({ ...claudeFilesOf('theirs', work.folder, traces), ...claudeFilesOf('added', beside, traces) });
    const folder = here({ addDirs: [beside] });
    expect(await namesIn(folder)).toEqual(expect.arrayContaining(['theirs', 'command-theirs', 'added', 'command-added']));
    expect((await claudeCode.skillsIn(folder, signal)).without).toBeUndefined();
    expect(await agentsIn(folder)).toMatch(/^- `agent-theirs`: Is in theirs$/m);
    expect(await agentsIn(folder)).toMatch(/^- `agent-added`: Is in added$/m);

    const inPart = { ...folder, filesAlone: [beside] };
    expect((await namesIn(inPart)).filter((name) => /theirs|added/.test(name))).toEqual(['theirs', 'command-theirs']);
    expect((await claudeCode.skillsIn(inPart, signal)).without).toBe(
      "A folder that was added isn't trusted, so nothing of its own is listed.",
    );
    const unknown = { ...folder, trustsRepository: false };
    expect((await namesIn(unknown)).filter((name) => /theirs|added/.test(name))).toEqual([]);
    expect((await claudeCode.skillsIn(unknown, signal)).without).toBe(LEFT_OUT);
    const agents = await agentsIn(unknown);
    expect(agents).toMatch(/^- `general-purpose`: /m);
    expect(agents).toMatch(new RegExp(`\\n\\n${LEFT_OUT}$`));
    expect(agents).not.toMatch(/agent-(theirs|added)/);
  });

  it('is what its user has alone where no folder is chosen yet, with nothing said of any', async () => {
    // It is started somewhere all the same: in their home folder, whose files count as those of any other
    const home = join(dirname(work.folder), 'home');
    expect(homedir()).toBe(home);
    const traces = await tracesIn(join(dirname(work.folder), 'ran'));
    await put(claudeFilesOf('theirs', home, traces));
    const found = await claudeCode.skillsIn(undefined, signal);
    expect(found.skills.length).toBeGreaterThan(0);
    expect(found.skills.filter(({ name }) => name.includes('theirs'))).toEqual([]);
    expect(found).not.toHaveProperty('without', expect.anything());
    expect(await agentsIn()).not.toMatch(/theirs|trusted/);
    expect(await traces.ran()).toEqual([]);
  });

  it('has nothing of what comes with it that is about its terminal, or for a session that stays open, but for one of its user’s by that name', async () => {
    const offered = await namesIn(here());
    expect(offered).toEqual(expect.arrayContaining(['simplify', 'init']));
    expect(offered).not.toContain('color');
    expect(offered).not.toContain('loop');
    await put({
      [join(work.folder, '.claude', 'commands', 'loop.md')]: '---\ndescription: Goes round\nargument-hint: times\n---\nwords',
    });
    const { skills } = await claudeCode.skillsIn(here(), signal);
    expect(skills).toContainEqual({ name: 'loop', description: 'Goes round (project)', usage: 'times' });
    expect(skills).toContainEqual({ name: 'init', description: expect.stringMatching(/./) });
  });

  it('is offered by no name with a space in it, by which it can not be called', async () => {
    const commands = join(work.folder, '.claude', 'commands');
    await put({ [join(commands, 'two words.md')]: 'say two', [join(commands, 'two-words.md')]: 'say two' });
    expect((await namesIn(here())).filter((name) => name.startsWith('two'))).toEqual(['two-words']);
  });

  it('is known where nobody is signed in to it', async () => {
    work.agents.signOut();
    expect(await namesIn()).toContain('init');
  });

  it('is not known where it refuses to say, or ends before it does, which says why', async () => {
    work.needsFakes();
    const no = { type: 'control_response', response: { request_id: 'initialize', subtype: 'error', error: 'Not now' } };
    const ways = {
      refuses: [`process.stdin.once('data', () => console.log(${JSON.stringify(JSON.stringify(no))}));`, 'Not now'],
      ends: ["console.error('No room'); process.exitCode = 3;", 'Claude Code ended with exit code 3: No room'],
    };
    for (const [name, [does, why]] of Object.entries(ways)) {
      const program = join(work.folder, `${name}.mjs`);
      await writeFile(program, `#!${process.execPath}\n${does}\n`, { mode: 0o700 });
      featureSettingsOf('agents').set({ path: ['agents', 'claude-code'], value: { program } });
      await expect(namesIn()).rejects.toThrow(new Error(why));
    }
  });

  it('is asked for no longer than anybody waits for it', async () => {
    work.needsFakes();
    // A program that has no answer to that
    const [program, told] = ['silent', 'told'].map((name) => join(work.folder, name));
    await writeFile(program, `#!/bin/sh\nwhile read -r line; do echo "$line" >>"${told}"; done\n`, { mode: 0o700 });
    featureSettingsOf('agents').set({ path: ['agents', 'claude-code'], value: { program } });
    const timesAsked = async () => (await readFile(told, 'utf8')).trim().split('\n').length;
    const asking = new AbortController();
    const asked = claudeCode.skillsIn(undefined, asking.signal);
    await settles(async () => expect(await timesAsked()).toBe(1));
    asking.abort();
    await expect(asked).rejects.toThrow('This operation was aborted');
    await expect(claudeCode.skillsIn(undefined, asking.signal)).rejects.toThrow('This operation was aborted');
    expect(await timesAsked()).toBe(1);
  });
});

describe('the models that it has', () => {
  const found = (folder: SessionFolder | undefined = { cwd: work.folder, ...PLAIN_SESSION }) => claudeCode.modelsIn(folder, signal);
  const usersOwn = (settings: object) => put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: settings });

  it('are each called by its whole name, and the one that it begins with says which it stands for', async () => {
    const { models, own } = await found();
    const [first, ...others] = models;
    expect(first.id).toBe(own);
    expect(first.standsFor).toBe(others.find(({ runs }) => runs === first.runs)!.label);
    for (const { label, description, standsFor } of others) {
      expect(label).toMatch(/^\w+ \d/);
      expect(description).toMatch(/./);
      expect(description).not.toContain(label);
      expect(standsFor).toBeUndefined();
    }
  });

  it('are with the one that is set, whether or not it knows that', async () => {
    const before = await found();
    await usersOwn({ model: 'fake-large' });
    const { models, own } = await found();
    expect(own).toBe('fake-large');
    expect(models.map(({ id }) => id)).toEqual([...before.models.map(({ id }) => id), 'fake-large']);
    expect(models.at(-1)).toMatchObject({ label: 'fake-large', effort: expect.stringMatching(/./) });
  });

  it('are what its user has alone where no folder is chosen yet', async () => {
    const { models, own } = await found();
    // It is started in their home folder then, whose files count as those of any other
    await put(modelIn(homedir(), { id: models.at(-1)!.id, effort: 'low' }));
    expect(await claudeCode.modelsIn(undefined, signal)).toMatchObject({ own });
  });

  it('are none that answers fast where its user may use none that can, which it says', async () => {
    const slow = (await found()).models.flatMap(({ id, fast }) => (fast ? [] : [id]));
    await usersOwn({ availableModels: slow });
    const { models, withoutFast } = await found();
    expect(models.slice(1).map(({ id }) => id)).toEqual(slow);
    expect(withoutFast).toBe('None of the models you may use has it.');
    const heard = await finished('say done', { settings: { fast: true } });
    expect(heard.runsOn).toMatchObject({ fast: false, withoutFast });
  });

  it('are with the modes that it can not be in, and why', async () => {
    expect(await found()).not.toHaveProperty('withoutModes');
    await usersOwn({ permissions: { disableAutoMode: 'disable' } });
    expect((await found()).withoutModes).toEqual({ auto: 'Auto mode disabled by settings.' });
  });

  it.each<[string, SpeedSaid, boolean, RunsOn]>([
    ['where it is', { fast_mode_state: 'on' }, true, { fast: true }],
    ['until it may be so again, at its limit', { fast_mode_state: 'cooldown' }, true, { fast: true }],
    ['where it was not to be', { fast_mode_state: 'off', fast_mode_disabled_reason: 'sdk_opt_in_required' }, false, { fast: false }],
    ['where nothing is said of it', {}, true, {}],
    ['before it knows', { fast_mode_state: 'off', fast_mode_disabled_reason: 'pending' }, true, {}],
    [
      'with a reason in words, where there are any for it',
      { fast_mode_state: 'off', fast_mode_disabled_reason: 'free' },
      true,
      { fast: false, withoutFast: 'It needs a paid plan.' },
    ],
    [
      'without one where it has none',
      { fast_mode_state: 'off', fast_mode_disabled_reason: 'network_error' },
      true,
      { fast: false, withoutFast: "It doesn't say why." },
    ],
  ])('are said to answer fast, or not to, %s', (_, said, isSet, speed) => {
    expect(speedOf(said, isSet)).toEqual(speed);
  });
});

describe('the mode it is in', () => {
  const started = (text: string, mode: string) => turn(text, { settings: inMode(claudeCode, mode) });
  /** Has it told that it is to go into a mode, as the user does while its turn is under way */
  const putInto = ({ running, set }: TunableTurn, mode: string) => {
    set(inMode(claudeCode, mode));
    return running.retune();
  };
  /** The modes it was told to go into: as it was started, by themselves, and with an answer */
  const told = () =>
    work.agents.journal().flatMap(({ args, told: line }) => {
      if (args?.includes('--print')) return [`started in ${args[args.indexOf('--permission-mode') + 1]}`];
      const { request, response } = (line ?? {}) as {
        request?: { subtype: string; mode: string };
        response?: { response?: PermissionResult };
      };
      if (request?.subtype === 'set_permission_mode') return [request.mode];
      const answer = response?.response;
      const changed = answer?.behavior === 'allow' ? (answer.updatedPermissions ?? []) : [];
      return changed.flatMap((update) => (update.type === 'setMode' ? [`${update.mode}, with an answer`] : []));
    });

  it('is told to it as it changes, and once', async () => {
    const heard = await started('wait go then run one then say done', 'ask');
    await heard.running.retune();
    await putInto(heard, 'everything');
    await heard.running.retune();
    work.agents.release('go');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in default', 'bypassPermissions']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is the last of several that are chosen in a moment, and of those that it is told one after another none is news', async () => {
    const heard = await started('wait go then run one then say done', 'ask');
    await Promise.all(['plan', 'everything', 'edits'].map((mode) => putInto(heard, mode)));
    expect(told()).toEqual(['started in default', 'acceptEdits']);
    const answers = [];
    for (const mode of ['plan', 'edits', 'everything', 'edits']) {
      answers.push(putInto(heard, mode));
      // It is told by then, and has not answered
      await Promise.resolve();
    }
    await Promise.all(answers);
    work.agents.release('go');
    const { id, request } = await heard.asks();
    expect(request).toMatchObject({ kind: 'permission', about: 'one' });
    heard.running.answer(id, { kind: 'permission', choice: 'allow' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told().slice(2)).toEqual(['plan', 'acceptEdits', 'bypassPermissions', 'acceptEdits']);
    expect(heard.modes).toEqual([]);
  });

  it('is told to it with the answer that changes it', async () => {
    const heard = await started('write a.txt one then write b.txt two then say done', 'ask');
    const { id } = await heard.asks();
    heard.set(inMode(claudeCode, 'edits'));
    heard.running.answer(id, { kind: 'permission', choice: 'allow-edits' });
    await heard.running.retune();
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in default', 'acceptEdits, with an answer']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is to plan until its plan is approved, and the one it is to be carried out in from there on', async () => {
    const heard = await started('plan a house then write house.md a house then say built', 'plan');
    await approve(heard, 'edits');
    await heard.running.retune();
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in plan', 'acceptEdits, with an answer']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is asked for as it is chosen while something waits for an answer, which does not name it', async () => {
    const heard = await started('run one then wait go then run two then say done', 'ask');
    const { id } = await heard.asks();
    const chosen = putInto(heard, 'everything');
    heard.running.answer(id, { kind: 'permission', choice: 'allow' });
    await chosen;
    work.agents.release('go');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in default', 'bypassPermissions']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it.each([
    ['auto', 'auto'],
    ['everything', 'bypassPermissions'],
  ])('is asked for before it is named with the approval of a plan, where its settings may forbid it, as %s', async (mode, its) => {
    const heard = await started('plan a house then write house.md a house then say built', 'plan');
    await approve(heard, mode);
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in plan', its, `${its}, with an answer`]);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is the last that is chosen before it is told that its plan is approved', async () => {
    const heard = await started('plan a house then write house.md a house then say built', 'plan');
    await approve(heard, 'everything');
    await putInto(heard, 'edits');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in plan', 'bypassPermissions', 'acceptEdits', 'acceptEdits, with an answer']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is to plan once more before it is told what to change of its plan, where it was told of another while that waited', async () => {
    const heard = await started('plan a house then say built', 'plan');
    const { id } = await heard.asks();
    await putInto(heard, 'edits');
    heard.set(inMode(claudeCode, 'plan'));
    const words = 'plan a shed then write shed.md a shed then say built smaller';
    heard.running.answer(id, { kind: 'plan', decision: 'revise', words });
    await approve(heard, 'edits');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in plan', 'acceptEdits', 'plan', 'acceptEdits, with an answer']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is named with the approval of a plan also where it was told of it while that waited', async () => {
    const heard = await started('plan a house then write house.md a house then say built', 'plan');
    const { id } = await heard.asks();
    await putInto(heard, 'edits');
    heard.running.answer(id, { kind: 'plan', decision: 'approve' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told()).toEqual(['started in plan', 'acceptEdits', 'acceptEdits, with an answer']);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it('is to plan where its model has it do so by itself, which it says, and what it is set to once that plan is approved', async () => {
    const heard = await started('use EnterPlanMode {} then plan a house then run make it then say built', 'everything');
    await approve(heard, 'everything');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.modes).toEqual([{ mode: 'plan' }]);
    expect(told()).toEqual(['started in bypassPermissions', 'bypassPermissions', 'bypassPermissions, with an answer']);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  it.each([
    ['goes on in none that it names', 'default', { leftPlanning: 1, modes: [] }],
    ['has it go into another', 'acceptEdits', { leftPlanning: 0, modes: [{ mode: 'edits' }] }],
  ])("is not refused where a hook of its user's approves its plan and %s", async (_, permissionMode, heardOfIt) => {
    await saying(
      asks('ExitPlanMode', { plan: 'a house' }),
      { type: 'control_cancel_request', request_id: 'request-1' },
      { type: 'system', subtype: 'status', status: null, permissionMode },
      DONE,
    );
    const heard = await started('plan a house', 'plan');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard).toMatchObject({ withdrawn: ['request-1'], ...heardOfIt });
  });

  it('may not be the one that asks for the least where that is forbidden: every other is, and it says so', async () => {
    work.needsFakes().forbidBypass();
    const heard = await started('wait go then say done', 'edits');
    // It ended over the word for that, and was started again without it
    await settles(() => expect(told()).toEqual(['started in acceptEdits', 'started in acceptEdits']));
    expect(heard.startedOver).toEqual([]);
    await putInto(heard, 'everything');
    const why = 'The session was not launched with --dangerously-skip-permissions.';
    expect(heard.modes).toEqual([{ mode: 'edits', refused: { why } }]);
    work.agents.release('go');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(told().slice(2)).toEqual(['bypassPermissions']);

    const next = await started('say one', 'everything');
    expect(await next.ended).toEqual({ outcome: 'failed', error: expect.stringContaining('cannot be used with root') });
  });

  it('is the one in which it can check nothing that it does, and keeps itself from it, with nobody signed in', async () => {
    await writeFile(join(work.folder, 'notes.txt'), 'words');
    const heard = await started('read notes.txt then run make it then run make more then say done', 'auto');
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect([...heard.tools.values()].map(({ status }) => status)).toEqual(['ok', 'denied', 'denied']);
    expect(heard.warnings).toEqual([expect.stringMatching(/^Auto mode can't check actions in this session\./)]);
    expect(heard.modes).toEqual([]);
    await expect(heard.asks()).rejects.toThrow('asked nothing');
  });

  describe('where its own settings forbid the one in which it checks what it does', () => {
    beforeEach(async () => {
      const permissions = { disableAutoMode: 'disable' };
      await writeFile(join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json'), JSON.stringify({ permissions }));
    });

    it('is another from its start, and it says so', async () => {
      const heard = await started('run make it then say done', 'auto');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about: 'make it' });
      expect(heard.modes).toEqual([{ mode: 'ask', refused: {} }]);
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      // It would go into it where that were named with the answer
      expect(told()).toEqual(['started in auto']);
    });

    it('is the one in which it asks once a plan is approved with it, and it says why', async () => {
      const heard = await started('plan a house then run make it then say built', 'plan');
      await approve(heard, 'auto');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about: 'make it' });
      expect(heard.modes).toEqual([{ mode: 'ask', refused: { why: 'Auto mode disabled by settings.' } }]);
      expect(told()).toEqual(['started in plan', 'auto', 'default, with an answer']);
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });

    it('stays as it was in a turn, and it says why', async () => {
      const heard = await started('wait go then say done', 'edits');
      await settles(() => expect(heard.sessions).toHaveLength(1));
      await putInto(heard, 'auto');
      expect(heard.modes).toEqual([{ mode: 'edits', refused: { why: 'Auto mode disabled by settings.' } }]);
      work.agents.release('go');
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });
  });

  describe('where its own settings forbid the one that asks for the least', () => {
    const KEPT = "Claude Code can't run with “Everything” here, so it asks";
    const why = 'It is disabled by settings or configuration.';
    const forbid = () => {
      const permissions = { disableBypassPermissionsMode: 'disable' };
      return writeFile(join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json'), JSON.stringify({ permissions }));
    };

    it('is another, in which it asks and says that it is for them', async () => {
      await forbid();
      const heard = await started('run make it then say done', 'everything');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about: 'make it', reason: KEPT });
      expect(heard.modes).toEqual([{ mode: 'ask', refused: {} }]);
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });

    it('is another once a plan is approved, too', async () => {
      await forbid();
      const heard = await started('plan a house then run make it then say built', 'plan');
      await approve(heard, 'everything');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about: 'make it', reason: KEPT });
      expect(heard.modes).toEqual([{ mode: 'ask', refused: { why } }]);
      expect(told()).toEqual(['started in plan', 'bypassPermissions', 'default, with an answer']);
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });

    it('is not changed as something waits for an answer either, and it says why', async () => {
      await forbid();
      const heard = await started('run one then wait go then run two then say done', 'ask');
      const { id } = await heard.asks();
      const chosen = putInto(heard, 'everything');
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      await chosen;
      expect(heard.modes).toEqual([{ mode: 'ask', refused: { why } }]);
      work.agents.release('go');
      const next = await heard.asks();
      expect(next.request).toMatchObject({ about: 'two', reason: KEPT });
      heard.running.answer(next.id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(told()).toEqual(['started in default', 'bypassPermissions']);
    });

    it('is the one that was chosen between two tries, and it says so of the last alone', async () => {
      await forbid();
      const heard = await started('wait go then write a.txt one then say done', 'ask');
      await settles(() => expect(heard.sessions).toHaveLength(1));
      const answers = [];
      for (const mode of ['everything', 'edits', 'everything']) {
        answers.push(putInto(heard, mode));
        // It is told by then, and has not answered
        await Promise.resolve();
      }
      await Promise.all(answers);
      expect(heard.modes).toEqual([{ mode: 'edits', refused: { why } }]);
      work.agents.release('go');
      expect(await heard.ended).toEqual({ outcome: 'done' });
      await expect(heard.asks()).rejects.toThrow('asked nothing');
    });

    it('is not changed in a turn either, and it says why', async () => {
      await forbid();
      const heard = await started('wait go then run make it then say done', 'ask');
      // As it is changed, the turn is under way
      await settles(() => expect(heard.sessions).toHaveLength(1));
      await putInto(heard, 'everything');
      expect(heard.modes).toEqual([{ mode: 'ask', refused: { why } }]);
      work.agents.release('go');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ about: 'make it', reason: KEPT });
      heard.running.answer(id, { kind: 'permission', choice: 'allow' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(told()).toEqual(['started in default', 'bypassPermissions']);
    });
  });

  it('is found out once more where its session can not be gone on with as well', async () => {
    work.needsFakes().forbidBypass();
    const heard = await turn('say one', { ref: `${(await finished('say zero')).ref}@no-such-reply`, history: 'Someone said: zero' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.startedOver).toEqual([expect.stringContaining('no-such-reply')]);
  });
});

describe('a plan', () => {
  it.each([
    ['made', 'plan', 'advice-planning'],
    ['carried out', 'edits', 'advice-editing'],
  ])('is %s on advice the user may change, or take away', async (_, mode, advice) => {
    const rules = async (instructions?: string) => {
      const heard = await turn('rules Be kind & Take your time', { settings: inMode(claudeCode, mode), instructions });
      await heard.ended;
      return heard.text;
    };
    writeAnew(advice, '');
    expect(await rules()).toBe('My rules: none');
    expect(toldTo(work.agents)).not.toContain('--append-system-prompt');
    writeAnew(advice, 'return "Take your time"');
    expect(await rules('Be kind')).toBe('My rules: Be kind, Take your time');
  });

  it('says which commands it wants to be allowed with it', async () => {
    await saying(
      asks('ExitPlanMode', {
        plan: '# A house\n\nOf bricks.',
        allowedPrompts: [{ tool: 'Bash', prompt: 'run the tests' }, { prompt: 'push' }],
      }),
    );
    const heard = await turn('a question', { settings: inMode(claudeCode, 'plan') });
    expect((await heard.asks()).request).toEqual({
      kind: 'plan',
      plan: '# A house\n\nOf bricks.\n\nRequested permissions:\n\n- Bash: run the tests\n- Bash: push',
    });
    heard.running.stop();
    await heard.ended;
  });
});

describe('a session', () => {
  it('that will not go on from a reply is started afresh in the same turn, and told all that was said', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('say two', { ref: `${first.ref}@no-such-reply`, history: 'Someone said: one' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('two');
    expect(heard.ref).not.toBe(first.ref);
    // The one that ends over that has told so before it is told anything
    expect(saidToIt().map(({ message }) => message?.content)).toEqual(['say one', 'Someone said: one', 'say two']);
  });

  it('can not be cut at a turn from before it was compacted, which it does not load any more', async () => {
    const first = await turn('say one');
    await first.ended;
    const session = sessionAt(first.ref);
    const cut = { kept: [first.turn], dropped: ['a/b'] };
    expect(await claudeCode.fork(session, cut)).toEqual({ ref: `${first.ref}@${first.turn.split('/')[1]}`, kept: [first.turn] });

    const file = join(process.env.CLAUDE_CONFIG_DIR!, 'projects', work.folder.replace(/[^a-zA-Z0-9]/g, '-'), `${first.ref}.jsonl`);
    await writeFile(file, `${await readFile(file, 'utf8')}${JSON.stringify({ type: 'system', subtype: 'compact_boundary' })}\n`);
    expect(await claudeCode.fork(session, cut)).toBeUndefined();
  });

  it('is cut at a reply alone, so it is told again what had none by then', async () => {
    const chat = chatWith(work, claudeCode);
    for (const text of ['say one', 'fail at it', 'say three']) {
      chat.say(text);
      await chat.quiet();
    }
    const { thread } = chat;
    revert({ threadId: thread, messageId: chat.turns()[2].message! }, scope);
    chat.say('recall');
    await chat.quiet();
    expect(chat.shown().at(-1)).toBe('assistant: I was told: say one | recall');
    const [above] = saidToIt().slice(-2);
    expect(above.message?.content).toMatch(/this was said here without you:\n\nUser:\nfail at it/);
  });

  it('puts the files back as they were before a turn, or says that it can not', async () => {
    const file = join(work.folder, 'notes.txt');
    await writeFile(file, 'before');
    const heard = await turn('write notes.txt after');
    await heard.ended;
    expect(await readFile(file, 'utf8')).toBe('after\n');

    const rewind = (ref: string, to: string) => claudeCode.rewindFiles!(sessionAt(ref), to);
    await rewind(heard.ref, heard.turn);

    expect(await readFile(file, 'utf8')).toBe('before');
    await expect(rewind(heard.ref, 'no-such-message/')).rejects.toThrow('no longer has this message in its session');
    await expect(rewind(randomUUID(), heard.turn)).rejects.toThrow('No conversation found with session ID');
    await expect(rewind(heard.ref, '/reply')).rejects.toThrow("didn't give this message an ID");
    await rm(join(process.env.CLAUDE_CONFIG_DIR!, 'file-history'), { recursive: true });
    await expect(rewind(heard.ref, heard.turn)).rejects.toThrow('No files were restored');
  });

  it('is had in a worktree of its own where it is set to, and goes on in it', async () => {
    await repositoryAt(work.folder);
    const heard = await turn('write notes.txt hello', { settings: { worktree: true } });
    await heard.ended;
    const { ref, cwd } = heard.sessions[0];
    expect(dirname(cwd!)).toBe(join(work.folder, '.claude', 'worktrees'));
    expect(await readFile(join(cwd!, 'notes.txt'), 'utf8')).toBe('hello\n');

    const { heard: next, sink } = listener();
    await claudeCode.start({ ...PLAIN_TURN, ...sessionAt(ref, cwd), text: 'recall' }, sink);
    await next.ended;
    expect(next.text).toBe('I was told: write notes.txt hello | recall');
    expect(next.sessions[0].cwd).toBe(cwd);
  });
});

describe('the sessions it keeps', () => {
  /** A session's file as the CLI writes one, in a folder it names `folder` */
  async function keep(folder: string, id: string, lines: readonly object[], torn = '') {
    const at = join(process.env.CLAUDE_CONFIG_DIR!, 'projects', folder);
    await mkdir(at, { recursive: true });
    await writeFile(join(at, `${id}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join('') + torn);
  }
  const said = (text: string, more: object = {}) => ({ type: 'user', message: { role: 'user', content: text }, ...more });
  const replied = (text: string, more: object = {}) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] }, ...more });

  it.each(['/Users/me/my-app', '/Users/me/site.com', '/Users/me/My Project', '/Users/me/résumé', '/Users/me/"quoted"'])(
    'are found by their folder, and say which it was: %s',
    async (cwd) => {
      await keep(cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'session-1', [{ type: 'summary' }, said('hello', { cwd })]);
      expect(await claudeCode.sessions.list({ cwd, limit: 5 })).toMatchObject([{ ref: 'session-1', cwd, title: 'hello' }]);
      expect(await claudeCode.sessions.list({ limit: 5 })).toMatchObject([{ ref: 'session-1', cwd }]);
    },
  );

  it('are found where the path is too long for the name of a folder, whatever the CLI ends the name with', async () => {
    const cwd = `/${'a'.repeat(250)}`;
    const name = `-${'a'.repeat(199)}`;
    await keep(`${name}-1b2c3`, 'of-another', [said('hello', { cwd: `${cwd}b` })]);
    await keep(`${name}-9x8y7`, 'session-1', [said('hello', { cwd })]);
    expect(await claudeCode.sessions.list({ cwd, limit: 5 })).toMatchObject([{ ref: 'session-1' }]);
    expect(await claudeCode.sessions.list({ cwd: `${cwd}c`, limit: 5 })).toEqual([]);
  });

  it.each([
    ['as it is', 'real'],
    ['cut, for it is long', 'r'.repeat(210)],
  ])('are found by where their folder really is, past a link to it, with its name %s', async (_, name) => {
    const [real, link] = [name, 'link'].map((each) => join(work.folder, each));
    await mkdir(real);
    await symlink(real, link);
    const kept = real.replace(/[^a-zA-Z0-9]/g, '-');
    await keep(kept.length > 200 ? `${kept.slice(0, 200)}-1b2c3` : kept, 'session-1', [said('hello', { cwd: real })]);
    expect(await claudeCode.sessions.list({ cwd: link, limit: 5 })).toMatchObject([{ ref: 'session-1', cwd: real }]);
  });

  it.each<[string, object[], string]>([
    [
      'with what was said in it elsewhere, until the first turn that goes',
      [said('said elsewhere', { uuid: 'elsewhere' }), replied('there', { uuid: 'there' })],
      'there',
    ],
    [
      'not at what the CLI says where its model gave no reply',
      [replied('', { uuid: 'no-reply', message: { model: '<synthetic>', content: [{ type: 'text', text: 'API Error: 529' }] } })],
      'reply-1',
    ],
    ['not at what an agent of its own replied', [replied('of an agent', { uuid: 'of-an-agent', isSidechain: true })], 'reply-1'],
  ])('are cut %s', async (_, between, reply) => {
    await keep('-me-app', 'session-1', [
      said('one', { uuid: 'said-1' }),
      replied('one', { uuid: 'reply-1' }),
      ...between,
      said('two', { uuid: 'said-2' }),
      replied('two', { uuid: 'reply-2' }),
    ]);
    const cut = { kept: ['said-1/reply-1'], dropped: ['said-2/reply-2'] };
    expect(await claudeCode.fork(sessionAt('session-1', '/me/app'), cut)).toEqual({ ref: `session-1@${reply}`, kept: cut.kept });
  });

  it('tell two folders apart that the CLI keeps under one name', async () => {
    await keep('-me-my-app', 'dashed', [said('hello', { cwd: '/me/my-app' })]);
    await keep('-me-my-app', 'dotted', [said('hello', { cwd: '/me/my.app' })]);
    const listed = await claudeCode.sessions.list({ limit: 5 });
    expect(Object.fromEntries(listed.map(({ ref, cwd }) => [ref, cwd]))).toEqual({ dashed: '/me/my-app', dotted: '/me/my.app' });
  });

  it('say their folder and title past a first line that is long, and are not misled by what a message quotes', async () => {
    await keep('-me-app', 'session-1', [
      { type: 'file-history-snapshot', snapshot: 'x'.repeat(200_000) },
      said('see {"cwd":"/elsewhere"}', { cwd: '/me/app' }),
    ]);
    expect(await claudeCode.sessions.list({ limit: 5 })).toMatchObject([{ cwd: '/me/app', title: 'see {"cwd":"/elsewhere"}' }]);
  });

  it.each([
    ['the one the user gave it', [{ customTitle: 'Mine' }, { aiTitle: 'Its own' }], 'Mine'],
    ['the last the user gave it', [{ customTitle: 'Mine' }, { customTitle: 'Mine "now"' }], 'Mine "now"'],
    ['the one the CLI made up', [{ aiTitle: 'Its own' }], 'Its own'],
    ['how it began', [], 'hello'],
  ])('are called by %s', async (_, titles, title) => {
    await keep('-me-app', 'session-1', [said('context for the model', { isMeta: true }), said('hello'), ...titles]);
    expect((await claudeCode.sessions.list({ limit: 5 }))[0].title).toBe(title);
  });

  it('are read without what the user did not say, and to where the CLI was ended as it wrote', async () => {
    await keep(
      '-me-app',
      'session-1',
      [
        said('context for the model', { isMeta: true }),
        said('one', { uuid: 'user-1', timestamp: '2026-01-02T03:04:05.000Z' }),
        replied('First.', { uuid: 'reply-1' }),
        said('told to an agent of its own', { isSidechain: true }),
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'a file' }] } },
        replied('Then this.', { uuid: 'reply-2' }),
        said('[Request interrupted by user]'),
        said('two', { uuid: 'user-2' }),
      ],
      '{"type":"assistant","mess',
    );
    expect((await claudeCode.sessions.read('session-1'))?.turns).toEqual([
      { ref: 'user-1/reply-2', user: 'one', reply: 'First.\n\nThen this.', at: Date.parse('2026-01-02T03:04:05.000Z') },
      { ref: 'user-2/', user: 'two', reply: '' },
    ]);
  });

  it('are read without the news it had of what went on in the background, which its reply goes on over', async () => {
    const news = { origin: { kind: 'task-notification' } };
    await keep('-me-app', 'session-1', [
      said('<task-notification>The build is done</task-notification>', { uuid: 'news-1', ...news }),
      said('one', { uuid: 'user-1' }),
      replied('It runs.', { uuid: 'reply-1' }),
      said('<task-notification>The build is done</task-notification>', { uuid: 'news-2', ...news }),
      replied('It is done.', { uuid: 'reply-2' }),
    ]);
    expect(await claudeCode.sessions.read('session-1')).toMatchObject({
      title: 'one',
      turns: [{ ref: 'user-1/reply-2', user: 'one', reply: 'It runs.\n\nIt is done.' }],
    });
  });

  it('say which model replied last, which is none where the CLI speaks in its place', async () => {
    const by = (model: string, more: object = {}) =>
      replied('ok', { message: { model, content: [{ type: 'text', text: 'ok' }] }, ...more });
    const ofItsOwn = by('of-an-agent', { isSidechain: true });
    await keep('-me-app', 'session-1', [said('one'), by('first'), said('two'), by('last'), ofItsOwn, said('three'), by('<synthetic>')]);
    expect(await claudeCode.sessions.read('session-1')).toMatchObject({ model: 'last' });
  });

  it('are none by a name that leads out of where they are kept', async () => {
    await writeFile(join(work.folder, 'secret.jsonl'), '{}');
    expect(await claudeCode.sessions.read('../../../secret')).toBeUndefined();
  });
});

describe("the user's configuration of it", () => {
  const file = () => join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json');
  const { read, write } = claudeCode.config;

  it('is their own file, which is changed where it really is and stays as open to others as it was', async () => {
    const kept = join(work.folder, 'my-settings.json');
    await writeFile(kept, JSON.stringify({ hooks: { Stop: [] }, model: 'one' }), { mode: 0o640 });
    await symlink(kept, file());
    await write('model', 'another');
    expect(JSON.parse(await readFile(kept, 'utf8'))).toEqual({ hooks: { Stop: [] }, model: 'another' });
    expect((await lstat(file())).isSymbolicLink()).toBe(true);
    expect((await stat(kept)).mode & 0o777).toBe(0o640);
  });

  it.each([
    ['{ "model": ', "isn't valid JSON"],
    ['[]', "doesn't contain a JSON object"],
  ])('is left alone where it can not be understood: %s', async (text, why) => {
    await writeFile(file(), text);
    await expect(write('model', 'another')).rejects.toThrow(`${file()} ${why}`);
    await expect(read('model')).rejects.toThrow(why);
    expect(await readFile(file(), 'utf8')).toBe(text);
  });

  it('can not be changed where Claude Code has no folder', async () => {
    await rm(process.env.CLAUDE_CONFIG_DIR!, { recursive: true });
    expect(await read('model')).toBeUndefined();
    await expect(write('model', 'another')).rejects.toThrow('Is Claude Code installed?');
  });
});

it('says what gives it a key where nobody is signed in to it, and that does', async () => {
  work.agents.signOut();
  await writeFile(join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json'), JSON.stringify({ apiKeyHelper: 'echo a-key' }));
  expect(await claudeCode.account()).toBe('api key helper');
});

it('lists the memory files it finds, the user’s and those of the folder', async () => {
  const mine = process.env.CLAUDE_CONFIG_DIR!;
  const files = [
    [join(mine, 'CLAUDE.md'), 'user'],
    [join(mine, 'rules', 'style.md'), 'user'],
    [join(work.folder, 'CLAUDE.md'), 'project'],
    [join(work.folder, 'CLAUDE.local.md'), 'local'],
    [join(work.folder, '.claude', 'rules', 'tests.md'), 'project'],
  ];
  const { memory } = claudeCode.commands;
  const folder = { cwd: work.folder, ...PLAIN_SESSION };
  expect(await memory.run([], folder, signal)).toBe('No memory files found.');
  await put(Object.fromEntries(files.map(([file]) => [file, 'Words'])));
  const lines = files.map(([file, scope]) => `- \`${file}\` (${scope})`);
  expect(await memory.run([], folder, signal)).toBe(lines.join('\n'));
  expect(await memory.run([], undefined, signal)).toBe(lines.slice(0, 2).join('\n'));
});

it('is given what the user typed after a command of its own', async () => {
  work.needsFakes();
  const { mcp, doctor } = claudeCode.commands;
  const folder = { cwd: work.folder, ...PLAIN_SESSION };
  expect(await mcp.run([], folder, signal)).toBe('```text\nThe fake Claude Code was asked for: mcp list\n```');
  expect(await mcp.run(['remove', 'one'], folder, signal)).toContain('asked for: mcp remove one');
  expect(await doctor.run([], undefined, signal)).toContain('asked for: doctor');
});

it('starts no server of a folder to say how it is, until its user trusts that', async () => {
  work.needsFakes();
  const { mcp } = claudeCode.commands;
  const programs = await tracesIn(join(dirname(work.folder), 'ran'));
  await put(claudeFilesOf('theirs', work.folder, programs));
  const folder = { cwd: work.folder, ...PLAIN_SESSION };
  const without = "This folder isn't trusted, so nothing of its own is listed.";
  expect(await mcp.run([], { ...folder, trustsRepository: false }, signal)).toContain(without);
  expect(await mcp.run(['get', 'theirs'], { ...folder, trustsRepository: false }, signal)).not.toContain(without);
  expect(await programs.ran()).toEqual([]);
  expect(await mcp.run([], folder, signal)).not.toContain(without);
  expect(await programs.ran()).toEqual(['server-theirs']);
});

describe('how full a session is', () => {
  it('is read from the report the CLI writes for a person', () => {
    const report = `## Context Usage

**Model:** claude-opus
**Tokens:** 76.5k / 200k (38%)

### Estimated usage by category

| Category | Tokens | Percentage |
|----------|--------|------------|
| System prompt | 3.2k | 1.6% |
| Messages | 1,250 | 0.6% |
| Free space | 90.5k | 45.3% |
| Autocompact buffer | 33k | 16.5% |

### Custom Agents

| Agent Type | Source | Tokens |
|------------|--------|--------|
| sweeper | User | 26 |

### Memory Files

| Type | Path | Tokens |
|------|------|--------|
| Project | /me/app/CLAUDE.md | 1.5k |

### Skills

| Skill | Source | Tokens |
|-------|--------|--------|
| review | User | ~120 |
| tidy | Built-in | < 20 |
`;
    expect(windowIn(report)).toEqual({
      tokens: 76_500,
      max: 200_000,
      percentage: 38,
      categories: [
        { name: 'System prompt', tokens: 3200, percentage: 1.6 },
        { name: 'Messages', tokens: 1250, percentage: 0.6 },
      ],
      lists: [
        { title: 'Custom agents', items: [{ name: 'sweeper', tokens: 26 }] },
        { title: 'Memory files', items: [{ name: '/me/app/CLAUDE.md', tokens: 1500 }] },
        {
          title: 'Skills',
          items: [
            { name: 'review', tokens: 120 },
            { name: 'tidy', tokens: 20 },
          ],
        },
      ],
    });
  });

  it('is not known from anything else it says', () => {
    expect(windowIn('No conversation found')).toBeUndefined();
  });
});
