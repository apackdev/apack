/**
 * Tests for the child-env scrubber used by `execOnce` and `spawnStream`, how
 * `execOnce` reports each way its child can fail, and how a stream's child is ended.
 *
 * The scrub prevents an `ANTHROPIC_API_KEY` in the API server's environment
 * (loaded from `.env` via `process.loadEnvFile()`) from leaking into the Claude CLI subprocess,
 * where it would override the user's stored `claude auth login` session
 * and fail with "Invalid API key · Fix external API key".
 */

import { ClaudeExitError, ClaudeTimeoutError } from '#features/code/be/services/claude-code/errors.ts';
import { buildChildEnv, execOnce, spawnStream } from '#features/code/be/services/claude-code/runner.ts';

describe('buildChildEnv', () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-dev-placeholder';
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalKey;
  });

  it('strips ANTHROPIC_API_KEY from the default (inherited) env', () => {
    const env = buildChildEnv();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    // Other env vars pass through untouched.
    expect(env.PATH).toBe(process.env.PATH);
  });

  it('merges caller overrides into the default env', () => {
    const override = { ANTHROPIC_API_KEY: 'sk-ant-explicit', PATH: '/fake' };
    const env = buildChildEnv(override);
    // Overrides are merged but ANTHROPIC_API_KEY is still stripped.
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.PATH).toBe('/fake');
  });

  it('does not mutate the live process.env', () => {
    buildChildEnv();
    // The helper spreads process.env into a fresh object before deleting,
    // so the parent's own env must stay intact (llm.ts still needs the key).
    expect(process.env.ANTHROPIC_API_KEY).toBe('sk-ant-dev-placeholder');
  });

  it("sets ENABLE_TOOL_SEARCH=0 so deferred tools (ExitPlanMode, …) are always in Claude's initial tools list", () => {
    // Regression guard for the plan-mode UX breakage: Claude Code's
    // tool-search mode defaults to enabled, which hides every tool
    // tagged `shouldDefer: true` (including ExitPlanMode) from Claude
    // on the first turn. Without this env var, plan-mode sessions
    // never fire our ExitPlanMode approval flow because Claude can't
    // actually call the tool. See the leaked-source comment in
    // runner.ts's `buildChildEnv` for the full chain.
    const env = buildChildEnv();
    expect(env.ENABLE_TOOL_SEARCH).toBe('0');
  });

  it('sets ENABLE_TOOL_SEARCH=0 even when caller passes an override', () => {
    const override = { FOO: 'bar' };
    const env = buildChildEnv(override);
    expect(env.FOO).toBe('bar');
    expect(env.ENABLE_TOOL_SEARCH).toBe('0');
  });
});

describe('execOnce', () => {
  /** Node stands in for the CLI: what is under test is how each way a child can fail reaches the caller */
  const cli = { cliPath: process.execPath };

  it('answers with what the child wrote', async () => {
    const result = await execOnce(['-e', "process.stdout.write('1.2.3')"], cli);
    expect(result).toEqual({ stdout: '1.2.3', stderr: '', exitCode: 0 });
  });

  it('throws a ClaudeExitError carrying the exit code and stderr', async () => {
    const failed = execOnce(['-e', "process.stderr.write('not signed in'); process.exitCode = 2"], cli);
    await expect(failed).rejects.toMatchObject({ code: 'EXIT_NONZERO', exitCode: 2, stderr: 'not signed in' });
    await expect(failed).rejects.toBeInstanceOf(ClaudeExitError);
  });

  it('throws a ClaudeCliNotFoundError naming the path it tried', async () => {
    await expect(execOnce(['--version'], { cliPath: '/no/such/claude' })).rejects.toMatchObject({
      code: 'CLI_NOT_FOUND',
      attemptedPath: '/no/such/claude',
    });
  });

  // Each waiting child ends itself, so one that was not stopped is gone soon after its case
  const waits = ['-e', 'setTimeout(() => {}, 60_000)'];

  it('throws a ClaudeTimeoutError when the child outlives its timeout', async () => {
    await expect(execOnce(waits, { ...cli, timeoutMs: 200 })).rejects.toBeInstanceOf(ClaudeTimeoutError);
  });

  it("throws a ClaudeAbortError carrying the caller's reason when the caller stops it", async () => {
    const stopping = new AbortController();
    const run = execOnce(waits, { ...cli, signal: stopping.signal });
    const reason = new Error('the user closed the panel');
    stopping.abort(reason);
    await expect(run).rejects.toMatchObject({ code: 'ABORTED', cause: reason });
  });
});

/** A program that does nothing, past where a test left waiting on it fails, and then ends by itself */
const LIVES_ON = 'setTimeout(() => {}, 150_000)';

describe('spawnStream', () => {
  /** A child that says it is up, then does `onTerm` when told to end, and otherwise lives on */
  async function running(onTerm: string, killGraceMs?: number) {
    const stream = await spawnStream(
      ['-e', `process.on('SIGTERM', () => { ${onTerm} }); setInterval(() => {}, 1000); console.log('{"type":"up"}')`],
      { cliPath: process.execPath, cwd: process.cwd(), killGraceMs },
    );
    for await (const _line of stream.lines) break;
    return stream;
  }

  it('lets a child told to end do it in its own way', async () => {
    const stream = await running('process.exit(3)');
    stream.kill();
    expect(await stream.done()).toMatchObject({ exitCode: 3, signal: null });
  });

  it('kills a child that takes no notice of being told to end, so its turn gives the thread back', async () => {
    const stream = await running('', 50);
    stream.kill();
    expect(await stream.done()).toMatchObject({ signal: 'SIGKILL' });
  });

  it.each([
    ['ends', 'process.exitCode = 0', { exitCode: 0, signal: null }],
    ['is told to end', 'setInterval(() => {}, 1000)', { signal: 'SIGTERM' }],
  ])('is over when the child %s, with all it wrote, though a program it started still holds its output', async (_ends, then, ended) => {
    const lines = 2000;
    const stream = await spawnStream(
      [
        '-e',
        `
      const started = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(LIVES_ON)}], { stdio: 'inherit' })
      started.unref()
      console.log(JSON.stringify({ started: started.pid }))
      for (let n = 1; n <= ${lines}; n++) console.log(JSON.stringify({ n, text: 'x'.repeat(100) }))
      ${then}`,
      ],
      { cliPath: process.execPath, cwd: process.cwd() },
    );
    let started = 0;
    let last = 0;
    try {
      for await (const line of stream.lines) {
        if (!line.ok) throw line.error;
        const { started: pid, n } = line.value as { started?: number; n?: number };
        if (pid) started = pid;
        if (n) last = n;
        if (n === lines && 'signal' in ended && ended.signal) stream.kill();
      }

      expect(await stream.done()).toMatchObject(ended);
      expect(last).toBe(lines);
      expect(() => process.kill(started, 0), 'the program it started still runs').not.toThrow();
    } finally {
      if (started) process.kill(started, 'SIGKILL');
    }
  });

  it('is over when the child ends, though a program it started never stops writing to its output', async () => {
    // It ends as its output is closed, or by itself, past where a test left waiting on it fails
    const writes = `
      const line = Buffer.from('x'.repeat(1000) + String.fromCharCode(10))
      const end = Date.now() + 150_000
      process.send('writing')
      while (Date.now() < end) {
        try { require('node:fs').writeSync(1, line) } catch (error) { if (error.code !== 'EAGAIN') process.exit() }
      }`;
    const stream = await spawnStream(
      [
        '-e',
        `
      const stdio = ['ignore', 'inherit', 'ignore', 'ipc']
      require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(writes)}], { stdio })
        .once('message', () => process.exit())`,
      ],
      { cliPath: process.execPath, cwd: process.cwd() },
    );

    for await (const _line of stream.lines) continue;

    expect(await stream.done()).toMatchObject({ exitCode: 0 });
  });

  it('waits for a reader that is at something else, and leaves it nothing it did not get', async () => {
    const stream = await spawnStream(['-e', `for (let n = 1; n <= 300; n++) console.log(JSON.stringify({ n, text: 'x'.repeat(100) }))`], {
      cliPath: process.execPath,
      cwd: process.cwd(),
    });
    const exited = new Promise((resolve) => stream.child.once('exit', resolve));
    const read: number[] = [];
    for await (const line of stream.lines) {
      if (!line.ok) throw line.error;
      if (read.push((line.value as { n: number }).n) > 1) continue;
      await exited;
      // Far more turns of the event loop than reading what a process left takes, where nothing holds that up
      for (let turn = 0; turn < 100; turn++) await new Promise((resolve) => setImmediate(resolve));
    }
    expect(read).toEqual(Array.from({ length: 300 }, (_, index) => index + 1));
    expect(await stream.done()).toMatchObject({ exitCode: 0 });
  });
});
