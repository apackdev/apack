import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { _listProcesses } from '@apackdev/sdk/progress';
import { runWatched } from '../../../scripts/lib/watched-spawn.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watched-spawn-'));
afterEach(() => fs.rmSync(path.join(dir, 'pid'), { force: true }));

/** Runs a command that writes a pid to `$PID`, and answers how it ended, what it printed and whether that process runs */
async function watched(command: string, options: { idleMs?: number } = {}) {
  let printed = '';
  const outcome = await runWatched(command, {
    ...options,
    env: { ...process.env, PID: path.join(dir, 'pid') },
    output: (text) => (printed += text),
  });
  return { ...outcome, printed, runs: await runs() };
}

/** Whether the process of `$PID` runs. One that has ended is still listed until the system has taken its result, as a `Z` */
async function runs(): Promise<boolean> {
  if (!fs.existsSync(path.join(dir, 'pid'))) return false;
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  return (await _listProcesses())!.some((each) => each.pid === pid && !each.state.startsWith('Z'));
}

it('answers what a command answered, with what it printed', async () => {
  expect(await watched('echo out; echo err >&2; exit 3')).toMatchObject({ code: 3, printed: 'out\nerr\n' });
  expect(await watched('exit 0')).toMatchObject({ code: 0, printed: '' });
});

it('fails a command that leaves something running, names it and ends it', async () => {
  const ended = await watched('sleep 300 & echo $! > "$PID"');
  expect(ended).toMatchObject({ code: 1, runs: false, printed: expect.stringContaining('sleep 300') as string });
});

it('waits for what is ending by itself', async () => {
  expect(await watched('sleep 0.5 & echo $! > "$PID"')).toMatchObject({ code: 0, printed: '', runs: false });
});

it('ends a command that does nothing, with all it started, and says what each was at', async () => {
  const ended = await watched('sleep 300 & echo $! > "$PID"; wait', { idleMs: 2_000 });
  expect(ended.code).not.toBe(0);
  expect(ended.runs).toBe(false);
  expect(ended.printed).toMatch(/\[ended\] it .*\n[^]*sleep 300/);
});

it.each(['SIGINT', 'SIGTERM'] as const)('leaves nothing running when it is interrupted by %s', async (signal) => {
  const module = JSON.stringify(path.resolve(import.meta.dirname, '../../../scripts/lib/watched-spawn.ts'));
  // A shell between, so the process that has to end is not the one that was started
  const command = JSON.stringify(`sleep 300 & echo $! > "${path.join(dir, 'pid')}"; echo started; wait`);
  const script = `const { runWatched } = await import(${module}); await runWatched(${command}, { output: (text) => process.stdout.write(text) }); console.log('answered');`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  let printed = '';
  child.stdout.on('data', (chunk: Buffer) => (printed += chunk.toString()));
  await once(child.stdout, 'data');
  expect(await runs()).toBe(true);

  child.kill(signal);
  const [, endedBy] = (await once(child, 'exit')) as [number | null, NodeJS.Signals | null];
  expect({ endedBy, runs: await runs() }).toEqual({ endedBy: signal, runs: false });
  // The shell may still say what became of what it started
  expect(printed).not.toContain('answered');
});
