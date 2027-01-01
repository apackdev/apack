// A question to Codex that belongs to no thread, by its `exec`, which says in lines of JSON what comes of it.
import { parseLine } from '#features/code/be/utils/ndjson.ts';
import { runAgent } from '../../agent-process.ts';
import type { OneOff } from '../../provider.ts';
import { reasonIn } from './failures.ts';
import { codex } from './program.ts';

/** What it says, as far as it is read here */
type ExecLine =
  | { type: 'item.completed'; item: { type: string; text?: string } }
  | { type: 'turn.failed'; error: { message: string } }
  | { type: 'thread.started' | 'turn.started' | 'turn.completed' };

// What it is asked can be longer than a system takes on a command line, so it is piped in, which `-` says. That nobody is
// there to be asked is a word of its configuration: the option for it is not one that `exec` has
const ARGS = ['exec', '-', '--json', '--sandbox', 'read-only', '--config', 'approval_policy=never', '--skip-git-repo-check', '--ephemeral'];

export async function askExec({ system, text, cwd, signal }: OneOff): Promise<string> {
  return answerIn(await runAgent(codex, ARGS, { cwd, input: `${system}\n\n${text}`, signal, timeoutMs: 60_000, whyIn: failureIn }));
}

/** The last thing it said. Before that it may have said what it is about to do */
export function answerIn(said: string): string {
  const messages = linesOf(said).flatMap((line) =>
    line.type === 'item.completed' && line.item.type === 'agent_message' ? [line.item.text] : [],
  );
  return messages.at(-1) ?? '';
}

function failureIn(said: string): string | undefined {
  const [failure] = linesOf(said).flatMap((line) => (line.type === 'turn.failed' ? [line.error.message] : []));
  return failure && reasonIn(failure);
}

/** The lines of what it said, without any that is no JSON */
const linesOf = (said: string) =>
  said.split('\n').flatMap((line) => {
    const read = parseLine(line);
    return read.ok ? [read.value as ExecLine] : [];
  });
