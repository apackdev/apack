// The runner a spec starts the CLI or a nested vitest with. A spec asserts on the code it answers, so only a code the
// command chose may be one.
import * as os from 'node:os';
import { expect, it, vi } from 'vitest';
import { runCommand } from '../_support/run-command.ts';

vi.spyOn(console, 'info').mockImplementation(() => {});

const node = (code: string, options?: { signal?: AbortSignal; env?: NodeJS.ProcessEnv }) =>
  runCommand(process.execPath, ['-e', code], os.tmpdir(), options);

it('answers with what a command wrote and the code it chose, a refusal as readily as a success', async () => {
  const says = 'process.stdout.write(process.env.SAYS); process.stderr.write("err"); process.exitCode = ';
  expect(await node(`${says}0`, { env: { SAYS: 'out' } })).toEqual({ code: 0, output: 'outerr', stdout: 'out' });
  expect(await node(`${says}3`, { env: { SAYS: 'out' } })).toEqual({ code: 3, output: 'outerr', stdout: 'out' });
});

it.each([
  ['never started', () => runCommand('no-such-command', ['--flag'], os.tmpdir()), /^no-such-command --flag: .*ENOENT/],
  ['was cancelled', () => node('setInterval(() => {}, 1000)', { signal: AbortSignal.abort() }), /it was cancelled/],
  ['ended on a signal', () => node('process.stdout.write("half"); process.kill(process.pid, "SIGKILL")'), /it ended on SIGKILL\nhalf$/],
])('rejects, naming the command, when it %s', async (_how, run, problem) => {
  await expect(run()).rejects.toThrow(problem);
});
