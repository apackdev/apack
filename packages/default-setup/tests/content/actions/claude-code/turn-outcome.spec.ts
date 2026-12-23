// How a turn ended, as its message and the brain are told: a `claude` process that dies is a turn that failed, with
// what it said, and one the user stopped is not. The process here is a real one, standing in for the CLI.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import { claudeCode } from '#features/code/be/services/claude-code/index.ts';
import { action as pauseTurn } from '../../../../src/content/actions/claude-code/pause-turn.ts';
import { chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { claudeState, claudeThread, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const INIT = { type: 'system', subtype: 'init', session_id: 'session-1', model: 'a-model', cwd: '/work' };
const said = (text: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });

/** A thread whose turns run `body` as the CLI, with `say(line)` to print a line of its output */
function threadRunning(body: string) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-stand-in-')));
  dirs.push(directory);
  const cliPath = path.join(directory, 'claude');
  fs.writeFileSync(cliPath, `#!${process.execPath}\nconst say = (line) => process.stdout.write(JSON.stringify(line) + '\\n');\n${body}\n`, {
    mode: 0o755,
  });
  const claude = standInClaude({ run: (options) => claudeCode.query({ ...options, cliPath }) });
  return { claude, threadId: claudeThread(directory) };
}

const lastReply = (threadId: any) =>
  chatQueries
    .threadData(threadId)!
    .messages!.filter((m: any) => m.sender !== 'user')
    .at(-1) as any;

it('ends a turn whose process died as one that failed, keeping what it had said', async () => {
  const { claude, threadId } = threadRunning(
    `say(${JSON.stringify(INIT)}); say(${JSON.stringify(said('Half of the ans'))}); process.stderr.write('out of memory'); process.exitCode = 137;`,
  );

  await sendToClaude(threadId, 'a question');

  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  expect(claude.completed()[0]).toMatchObject({ threadId, hadErrors: true, error: expect.stringContaining('out of memory') });
  expect(lastReply(threadId).text).toMatch(/^Half of the ans\n\n⚠️ .*137.*out of memory/s);
  expect(claudeState(threadId).chatState).toBe('error');
  expect(claudeState(threadId).sessionId, 'and the conversation can be gone on with').toBe('session-1');
});

it('ends a turn whose process was killed by the system as one that failed', async () => {
  const { claude, threadId } = threadRunning(`say(${JSON.stringify(INIT)}); setInterval(() => process.kill(process.pid, 'SIGKILL'), 1);`);

  await sendToClaude(threadId, 'a question');

  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  expect(claude.completed()[0]).toMatchObject({ hadErrors: true, error: expect.stringContaining('SIGKILL') });
});

it('does not end a turn the user stopped as one that failed', async () => {
  const { claude, threadId } = threadRunning(
    `say(${JSON.stringify(INIT)}); say(${JSON.stringify(said('Half of the ans'))}); setInterval(() => {}, 1000);`,
  );
  await sendToClaude(threadId, 'a question');
  await vi.waitFor(() => expect(lastReply(threadId).text).toContain('Half of the ans'));

  await pauseTurn({ threadId }, services);

  await vi.waitFor(() => expect(lastReply(threadId).responseTimestamp).toBeTypeOf('number'));
  expect(lastReply(threadId).text).toBe('Half of the ans');
  expect(claudeState(threadId)).toMatchObject({ chatState: 'idle', sessionId: 'session-1' });
  expect(claude.completed().filter((event) => event.hadErrors)).toEqual([]);
});

it('ends a turn whose process died waiting for permission as one that failed, and asks no more', async () => {
  const request = {
    type: 'control_request',
    request_id: 'r1',
    request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } },
  };
  const { claude, threadId } = threadRunning(`say(${JSON.stringify(INIT)}); say(${JSON.stringify(request)}); process.exitCode = 1;`);

  await sendToClaude(threadId, 'list the files');

  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  expect(claude.completed()[0]).toMatchObject({ hadErrors: true });
  expect(claudeState(threadId).pendingControlRequest).toBeUndefined();
  const asked = chatQueries.threadData(threadId)!.messages!.find((m: any) => m.blocks?.some((b: any) => b.type === 'approval')) as any;
  expect(asked.blockResponse).toEqual({ cancelled: true });
});

it('keeps a turn that gave its result a success, however its process then exits', async () => {
  const result = {
    type: 'result',
    subtype: 'success',
    session_id: 'session-1',
    result: 'the answer',
    total_cost_usd: 0.01,
    duration_ms: 5,
    is_error: false,
  };
  const { claude, threadId } = threadRunning(
    `say(${JSON.stringify(INIT)}); say(${JSON.stringify(result)}); process.stdin.resume(); process.stdin.on('end', () => process.exit(3));`,
  );

  await sendToClaude(threadId, 'a question');

  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  expect(claude.completed()[0]).toMatchObject({ hadErrors: false, costUsd: 0.01 });
  expect(lastReply(threadId).text).toBe('the answer');
});
