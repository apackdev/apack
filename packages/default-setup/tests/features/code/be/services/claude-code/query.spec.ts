/**
 * Tests for the `finaliseNoResult` helper — the single point in `query.ts`
 * that classifies a child-exit-without-a-result into a typed error.
 *
 * The real regression this guards against is an unhandled-rejection crash
 * that hit the API server: `pump()` used to reject directly from inside
 * its read loop before any caller had attached a `.catch`, and the fatal
 * `unhandledRejection` handler in `server.ts` called `process.exit(1)`.
 * The fix was two-fold:
 *  1. attach silent `.catch(() => {})` handlers to the deferred promises
 *     in `query()` so Node never sees them as unhandled
 *  2. consolidate the "stream ended" decision into `stream.done()`'s
 *     callback where stderr is available, via `finaliseNoResult`.
 *
 * These tests cover the decision matrix for (2). The silent-catch behaviour
 * in (1) is impractical to test deterministically without a real child
 * process, but the consolidated logic is pure and fully testable.
 */

import { ClaudeAbortError, ClaudeExitError, ClaudeProtocolError } from '#features/code/be/services/claude-code/errors.ts';
import { finaliseNoResult, query } from '#features/code/be/services/claude-code/query.ts';
import type { StreamHandle } from '#features/code/be/services/claude-code/runner.ts';
import type { DecodedLine } from '#features/code/be/services/claude-code/ndjson.ts';
import type { ControlRequestLine } from '#features/code/be/services/claude-code/types.ts';

import * as runner from '#features/code/be/services/claude-code/runner.ts';

describe('finaliseNoResult', () => {
  const args = ['--print', '--input-format', 'stream-json'] as const;

  describe('clean exit (code 0) without a result line', () => {
    it('returns ClaudeProtocolError', () => {
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: '' }, args, undefined);
      expect(err).toBeInstanceOf(ClaudeProtocolError);
      expect(err.code).toBe('PROTOCOL_ERROR');
    });

    it('includes stderr tail in the error message when stderr is non-empty', () => {
      const stderr = 'something went wrong\nwith an explanation';
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr }, args, undefined);
      expect(err.message).toContain('child stream ended without a result line');
      expect(err.message).toContain('something went wrong');
      expect(err.message).toContain('with an explanation');
    });

    it('omits the ": " suffix when stderr is empty', () => {
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: '' }, args, undefined);
      expect(err.message).toBe('Claude stream-json protocol error: child stream ended without a result line');
    });

    it('trims stderr before embedding', () => {
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: '\n\noops\n\n' }, args, undefined);
      expect(err.message).toContain(': oops');
      expect(err.message).not.toContain('\n\noops');
    });

    it('truncates very long stderr to the last 500 bytes', () => {
      const long = 'x'.repeat(1000) + 'tail-marker';
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: long }, args, undefined);
      expect(err.message).toContain('tail-marker');
      // The error prefix is fixed, so the total length is prefix + 500 + slack.
      expect(err.message.length).toBeLessThan(700);
    });
  });

  describe('non-zero exit', () => {
    it('returns ClaudeExitError carrying the exit code + stderr + args', () => {
      const err = finaliseNoResult({ exitCode: 2, signal: null, stderr: 'fatal: bad config' }, args, undefined);
      expect(err).toBeInstanceOf(ClaudeExitError);
      expect(err.code).toBe('EXIT_NONZERO');
      const asExit = err as ClaudeExitError;
      expect(asExit.exitCode).toBe(2);
      expect(asExit.stderr).toContain('fatal: bad config');
      expect(asExit.args).toEqual(args);
    });

    it('preserves the signal field when the child was killed', () => {
      const err = finaliseNoResult({ exitCode: -1, signal: 'SIGTERM', stderr: '' }, args, undefined);
      expect(err).toBeInstanceOf(ClaudeExitError);
      expect((err as ClaudeExitError).signal).toBe('SIGTERM');
    });
  });

  describe('abort signal', () => {
    it('returns ClaudeAbortError when the abort signal is set, regardless of exit code', () => {
      const controller = new AbortController();
      controller.abort('user cancelled');
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: '' }, args, controller.signal);
      expect(err).toBeInstanceOf(ClaudeAbortError);
      expect(err.code).toBe('ABORTED');
    });

    it('abort takes precedence over a non-zero exit code', () => {
      // If the child got killed as part of an abort, the exit code will be
      // non-zero but the real cause is the abort — report ClaudeAbortError.
      const controller = new AbortController();
      controller.abort();
      const err = finaliseNoResult({ exitCode: 143, signal: 'SIGTERM', stderr: 'Terminated' }, args, controller.signal);
      expect(err).toBeInstanceOf(ClaudeAbortError);
    });

    it('ignores a non-aborted signal (treats it as clean exit)', () => {
      const controller = new AbortController();
      const err = finaliseNoResult({ exitCode: 0, signal: null, stderr: '' }, args, controller.signal);
      expect(err).toBeInstanceOf(ClaudeProtocolError);
    });
  });
});

// ─── query() end-to-end plumbing with a mocked StreamHandle ─────────────────
// Regression coverage for the stdin-EOF deadlock AND its follow-up fix: the
// original deadlock was "never closing stdin", which left the CLI waiting
// for more input after emitting `result`. The naive fix was to close stdin
// synchronously right after writing the user turn — which worked for the
// deadlock but broke the bidirectional stdio permission flow (the CLI sees
// stdin EOF before it needs to ask for permission and either silently
// drops our response writes or short-circuits to its non-interactive
// fallback without emitting `can_use_tool` at all). The actual fix is to
// defer `stream.endInput()` until the `resultPromise` settles, so stdin
// stays writable during the turn and closes only after the CLI has
// emitted its terminal `result` line. These tests pin down that timing.

/** Build a fake StreamHandle backed by a manual line queue. */
function makeMockStream() {
  const writes: unknown[] = [];
  let endInputCalls = 0;
  let killed = false;

  // Queue of lines to feed into the pump. `null` marks end-of-stream.
  const queue: Array<DecodedLine | null> = [];
  const waiters: Array<(v: IteratorResult<DecodedLine>) => void> = [];

  const pushLine = (line: DecodedLine | null) => {
    const waiter = waiters.shift();
    if (waiter) {
      if (line === null) waiter({ value: undefined as unknown as DecodedLine, done: true });
      else waiter({ value: line, done: false });
    } else {
      queue.push(line);
    }
  };

  const lines: AsyncIterable<DecodedLine> = {
    [Symbol.asyncIterator]() {
      return {
        next: () => {
          if (queue.length > 0) {
            const next = queue.shift()!;
            if (next === null) return Promise.resolve({ value: undefined as unknown as DecodedLine, done: true });
            return Promise.resolve({ value: next, done: false });
          }
          return new Promise<IteratorResult<DecodedLine>>((resolve) => waiters.push(resolve));
        },
      };
    },
  };

  let exitResolve: ((v: { exitCode: number; signal: null; stderr: string }) => void) | null = null;
  const exitPromise = new Promise<{ exitCode: number; signal: null; stderr: string }>((resolve) => {
    exitResolve = resolve;
  });

  const handle: StreamHandle = {
    child: {} as StreamHandle['child'],
    lines,
    write(value: unknown) {
      writes.push(value);
      return true;
    },
    endInput() {
      endInputCalls++;
      // Simulate the CLI's reaction to EOF: flush any queued lines then end.
      // (In the tests below we preload the queue before the consumer drains.)
      pushLine(null);
      exitResolve?.({ exitCode: 0, signal: null, stderr: '' });
    },
    done() {
      return exitPromise;
    },
    kill() {
      killed = true;
    },
  };

  return {
    handle,
    writes,
    get endInputCalls() {
      return endInputCalls;
    },
    get killed() {
      return killed;
    },
    /** Enqueue a well-formed decoded line for the pump to consume. */
    pushEvent(line: unknown) {
      pushLine({ ok: true, value: line });
    },
    /** Force the stream to end without the caller calling endInput (multi-turn path). */
    forceExit() {
      pushLine(null);
      exitResolve?.({ exitCode: 0, signal: null, stderr: '' });
    },
  };
}

describe('query() — stdin EOF handling (single-turn default)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('closes stdin AFTER the turn completes — not synchronously on write', async () => {
    // CRITICAL invariant for the stdio permission flow: stdin must stay
    // writable while the pump is draining events, so any intermediate
    // `control_request { subtype: 'can_use_tool' }` can round-trip a
    // response back to the CLI. F1' moves the `stream.endInput()` call
    // from "immediately after writeUserTurn" to "after resultPromise
    // settles", which this test pins down.
    const mock = makeMockStream();
    vi.spyOn(runner, 'spawnStream').mockResolvedValue(mock.handle);

    // Preload the 3 events the CLI would emit in response to a simple turn.
    mock.pushEvent({ type: 'system', subtype: 'init', session_id: 'sess-1' });
    mock.pushEvent({ type: 'assistant', message: { role: 'assistant', content: [] } });
    mock.pushEvent({
      type: 'result',
      subtype: 'success',
      session_id: 'sess-1',
      result: 'hi there',
      duration_ms: 42,
    });

    const handle = await query({ prompt: 'hi', cwd: '/tmp' });

    // Two writes: [0] = initialize control_request (SDK handshake),
    // [1] = user turn. Initialize is sent unconditionally at spawn time
    // so the CLI's stdio permission flow knows we're an SDK host.
    expect(mock.writes).toHaveLength(2);
    expect((mock.writes[0] as { type: string; request: { subtype: string } }).type).toBe('control_request');
    expect((mock.writes[0] as { type: string; request: { subtype: string } }).request.subtype).toBe('initialize');
    expect((mock.writes[1] as { type: string }).type).toBe('user');

    // CRITICAL: stdin is NOT yet closed — the turn hasn't begun draining.
    // This is the guard the old test got wrong: the old implementation
    // would fire endInput synchronously here, which was the bug.
    expect(mock.endInputCalls).toBe(0);

    // Consumer drain — must terminate, not hang.
    const received: string[] = [];
    for await (const ev of handle.events) {
      received.push((ev as { type: string }).type);
    }
    expect(received).toEqual(['system', 'assistant', 'result']);

    // Result promise resolved with the normalised payload.
    const result = await handle.result;
    expect(result.sessionId).toBe('sess-1');
    expect(result.text).toBe('hi there');
    expect(result.durationMs).toBe(42);

    // After the result promise settles, the deferred autoClose fires and
    // stdin is finally EOF'd — flip the CLI into its clean exit path.
    // Wait a microtask for the `.then` callback to run.
    await Promise.resolve();
    expect(mock.endInputCalls).toBe(1);
  });

  it('leaves stdin open for a caller that answers the requests of the CLI', async () => {
    const mock = makeMockStream();
    vi.spyOn(runner, 'spawnStream').mockResolvedValue(mock.handle);

    const handle = await query({ prompt: 'hi', surfaceControlRequests: true, cwd: '/tmp' });

    // Two writes: initialize + user turn. stdin is left open for
    // respond() / send() until the caller closes it.
    expect(mock.writes).toHaveLength(2);
    expect((mock.writes[0] as { type: string }).type).toBe('control_request');
    expect((mock.writes[1] as { type: string }).type).toBe('user');
    expect(mock.endInputCalls).toBe(0);

    // Caller-side cleanup: explicit close() EOFs stdin.
    mock.pushEvent({ type: 'system', subtype: 'init', session_id: 'sess-2' });
    mock.pushEvent({
      type: 'result',
      subtype: 'success',
      session_id: 'sess-2',
      result: 'bye',
    });
    await handle.close();

    expect(mock.endInputCalls).toBe(1);
  });

  it('sends only the initialize handshake when no prompt is provided', async () => {
    const mock = makeMockStream();
    vi.spyOn(runner, 'spawnStream').mockResolvedValue(mock.handle);

    const handle = await query({ cwd: '/tmp' });

    // One write: the initialize control_request. No user turn because
    // the caller didn't pass `prompt` (multi-turn via send() mode).
    expect(mock.writes).toHaveLength(1);
    expect((mock.writes[0] as { type: string; request: { subtype: string } }).type).toBe('control_request');
    expect((mock.writes[0] as { type: string; request: { subtype: string } }).request.subtype).toBe('initialize');
    expect(mock.endInputCalls).toBe(0);

    // Force an exit so the test doesn't leak open handles.
    mock.forceExit();
    await handle.close();
  });
});

// ─── What the CLI asks for mid-turn ──────────────────────────────────────────
// A `control_request` line is a question the turn waits on. With `surfaceControlRequests` the consumer reads it among
// the events and answers it with `respond()`; without it nobody would, so the wrapper refuses it itself.

describe('query(): the requests of the CLI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  type Written = { type: string; response: { subtype: string; request_id: string; response?: unknown; error?: string } };

  /** What was written back to the CLI for its requests */
  const answers = (writes: unknown[]) =>
    (writes as Written[]).filter(({ type }) => type === 'control_response').map((line) => line.response);

  const asks = (request_id: string, request: Record<string, unknown>) => ({ type: 'control_request', request_id, request });
  const ended = { type: 'result', subtype: 'success', session_id: 'sess-1', result: 'done' };

  async function started(lines: unknown[], options: { surfaceControlRequests?: boolean } = {}) {
    const mock = makeMockStream();
    vi.spyOn(runner, 'spawnStream').mockResolvedValue(mock.handle);
    for (const line of [{ type: 'system', subtype: 'init', session_id: 'sess-1' }, ...lines, ended]) mock.pushEvent(line);
    const handle = await query({ prompt: 'edit the file', cwd: '/tmp', ...options });
    return { mock, handle };
  }

  it('hands each request to the consumer whole, and writes back the answer it gives under the id it was asked with', async () => {
    // Fields no type here names, which the CLI sends beside the ones a permission is decided on
    const edit = {
      subtype: 'can_use_tool',
      tool_name: 'Edit',
      input: { file_path: 'a.ts' },
      tool_use_id: 'tu-1',
      permission_suggestions: [{ type: 'allow_once' }],
      blocked_path: '/etc/passwd',
    };
    const bash = { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' }, tool_use_id: 'tu-2' };
    const { mock, handle } = await started([asks('ask-1', edit), asks('ask-2', bash)], { surfaceControlRequests: true });

    const asked: unknown[] = [];
    for await (const line of handle.events) {
      if (line.type === 'result') break;
      if (line.type !== 'control_request') continue;
      const { request_id, request } = line as ControlRequestLine;
      asked.push(request);
      handle.respond(
        request_id,
        request.tool_name === 'Edit'
          ? { behavior: 'allow', updatedInput: request.input as Record<string, unknown> }
          : { behavior: 'deny', message: 'not this one' },
      );
    }

    expect(asked).toEqual([edit, bash]);
    expect(answers(mock.writes)).toEqual([
      { subtype: 'success', request_id: 'ask-1', response: { behavior: 'allow', updatedInput: { file_path: 'a.ts' } } },
      { subtype: 'success', request_id: 'ask-2', response: { behavior: 'deny', message: 'not this one' } },
    ]);
  });

  it('denies a tool nobody was given to approve, and keeps the request out of the events', async () => {
    const { mock, handle } = await started([asks('ask-1', { subtype: 'can_use_tool', tool_name: 'Edit', input: {}, tool_use_id: 'tu-1' })]);

    const received: string[] = [];
    for await (const line of handle.events) received.push(line.type);

    expect(received).toEqual(['system', 'result']);
    expect(answers(mock.writes)).toEqual([
      { subtype: 'success', request_id: 'ask-1', response: { behavior: 'deny', message: expect.any(String) } },
    ]);
  });

  it('answers any other request with an error, since the turn waits on it too', async () => {
    const { mock, handle } = await started([asks('ask-1', { subtype: 'mcp_message' })]);
    for await (const _line of handle.events) {
      /* drain */
    }

    expect(answers(mock.writes)).toEqual([{ subtype: 'error', request_id: 'ask-1', error: expect.stringContaining('mcp_message') }]);
  });

  it('forwards user-type lines carrying tool_result blocks to the consumer iterator', async () => {
    // Regression guard for the tool-execution-error channel. The CLI
    // reports every tool outcome (success or failure) via a `user`-role
    // message whose `message.content` is an array containing a
    // `tool_result` block with `tool_use_id`, optional `is_error`, and
    // `content` carrying either the result payload or a
    // `<tool_use_error>…</tool_use_error>` envelope.
    //
    // Before chat.ts grew a handler for these lines, failed Edit/Write
    // tools were silently flipped to 'ok' at finalise(), so the UI
    // showed a fake green checkmark for actual failures. This test
    // pins the wrapper-level contract: the pump MUST forward the full
    // user line (including `message.content`'s array shape and all
    // tool_result fields) to the consumer iterator so downstream
    // handlers can act on it. If this regresses, the chat.ts branch
    // won't receive anything to handle.
    const mock = makeMockStream();
    vi.spyOn(runner, 'spawnStream').mockResolvedValue(mock.handle);

    mock.pushEvent({ type: 'system', subtype: 'init', session_id: 'sess-tr-1' });
    mock.pushEvent({
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_edit_1',
            content: '<tool_use_error>String to replace not found in file.</tool_use_error>',
            is_error: true,
          },
        ],
      },
      parent_tool_use_id: null,
    });
    mock.pushEvent({
      type: 'result',
      subtype: 'success',
      session_id: 'sess-tr-1',
      result: '',
    });

    const handle = await query({ prompt: 'edit', cwd: '/tmp' });

    const received: Array<{ type: string; message?: unknown }> = [];
    for await (const ev of handle.events) {
      received.push(ev as { type: string; message?: unknown });
    }

    // The user event with tool_result content survived the pump and
    // reached the consumer — chat.ts's branch can now act on it.
    const userEvt = received.find((e) => e.type === 'user');
    expect(userEvt).toBeDefined();
    const content = (userEvt?.message as { content?: unknown[] })?.content;
    expect(Array.isArray(content)).toBe(true);
    const toolResult = (content as Array<Record<string, unknown>>)[0];
    expect(toolResult.type).toBe('tool_result');
    expect(toolResult.is_error).toBe(true);
    expect(toolResult.tool_use_id).toBe('toolu_edit_1');
    expect(String(toolResult.content)).toContain('String to replace not found');
  });
});
