import { describeRefusal, runProcess } from '@apackdev/sdk/progress';

/**
 * How much CPU a command's tree may spend: for the one hang the idle watch can't see, a loop that spins. CPU rather than
 * the clock, since a busy machine stretches a command's wall time and leaves its CPU alone.
 */
const CEILING_MS = 900_000;

/**
 * Runs a command — the CLI, a nested `vitest run` — to its end and answers with its exit code and what it wrote, for a
 * spec that asserts on a refusal as readily as on a success. It rejects, naming the command, when the command never
 * started, stopped working, spun, or was stopped by `signal`: none of those is the command's own answer.
 */
export async function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  { signal, env }: { signal?: AbortSignal; env?: NodeJS.ProcessEnv } = {},
): Promise<{ code: number; output: string; stdout: string }> {
  const label = [command, ...args].join(' ');
  const started = performance.now();
  const outcome = await runProcess(command, args, {
    cwd,
    signal,
    cpuMs: CEILING_MS,
    env: { ...process.env, ...env, FORCE_COLOR: '0' },
  });
  console.info(`[run] ${label}: ${Math.round(performance.now() - started)}ms`);
  if (outcome.ok) return { code: 0, output: outcome.stdout + outcome.stderr, stdout: outcome.stdout };
  const { failure } = outcome;
  if (failure.kind === 'not-started') throw new Error(`${label}: ${failure.error.message}`, { cause: failure.error });
  const output = failure.stdout + failure.stderr;
  if (failure.kind === 'exited' && failure.exitCode !== null) return { code: failure.exitCode, output, stdout: failure.stdout };
  const why =
    failure.kind === 'refused'
      ? describeRefusal(failure.refusal)
      : failure.kind === 'aborted'
        ? 'was cancelled'
        : `ended on ${failure.signal}`;
  throw new Error(`${label}: it ${why}\n${output}`);
}
