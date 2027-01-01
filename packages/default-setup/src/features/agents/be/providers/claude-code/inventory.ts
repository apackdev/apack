// What Claude Code has in a folder, as it says before it is told anything: what a message may begin with there, its agents, and
// its models, which are read in `models.ts`.
import { describeEnd, hearLines, startAgent } from '../../agent-process.ts';
import type { FoundSkills, SessionFolder } from '../../provider.ts';
import { assertNewEnough } from '../../versions.ts';
import { claude, claudeEnv, foldersFor, INITIALIZE, NO_HOOKS, sourcesFor, STREAMING } from './program.ts';
import type { ClaudeLine, ControlResponseLine, Inventory } from './protocol.ts';

/** What it answers to a request */
type Answer = ControlResponseLine['response'];

/** What is in one, where it took the request */
export function contentOf<Content>(answer: Answer): Content {
  if (answer.subtype === 'error') throw new Error(answer.error);
  return answer.response as Content;
}

/** What it is asked beside what it has, by names of the caller's own, and what it is started with for that */
interface Asking<Name extends string> {
  settings?: string[];
  also?: Readonly<Record<Name, { subtype: string; [field: string]: unknown }>>;
}

/**
 * Asks it. No hook runs for that, and no server. What else a folder may name is a program that has a key for it, which it runs
 * only where its user trusts the folder. Without one it says what its user has
 */
export async function inventoryIn<Name extends string = never>(
  folder: SessionFolder | undefined,
  signal: AbortSignal,
  { settings = NO_HOOKS, also = {} as Record<Name, never> }: Asking<Name> = {},
): Promise<{ inventory: Inventory; answers: Record<Name, Answer> }> {
  const at = folder ?? { cwd: undefined, trustsRepository: false, addDirs: [], filesAlone: [] };
  const args = [...STREAMING, ...sourcesFor(at), ...settings, '--strict-mcp-config', ...foldersFor(at)];
  const cli = await startAgent(claude, args, { cwd: at.cwd, env: claudeEnv, signal });
  const callOff = cli.endUnlessWorking();
  const waiting = new Set(Object.keys(also));
  const answers: Record<string, Answer> = {};
  let first: Answer | undefined;
  cli.write(INITIALIZE);
  await hearLines(claude, cli, (line: ClaudeLine) => {
    if (line.type !== 'control_response') return;
    const { request_id: id } = line.response;
    if (id === INITIALIZE.request_id) {
      first = line.response;
      for (const [name, request] of Object.entries(also)) cli.write({ type: 'control_request', request_id: name, request });
    } else if (waiting.delete(id)) answers[id] = line.response;
    if (waiting.size === 0 || first?.subtype === 'error') void cli.close();
  });
  callOff();
  signal.throwIfAborted();
  const inventory = first?.subtype === 'success' ? (first.response as unknown as Inventory) : undefined;
  await assertNewEnough(claude, inventory?.claude_code_version, signal);
  if (inventory && waiting.size === 0) return { inventory, answers };
  throw new Error(first?.subtype === 'error' ? first.error : describeEnd(claude, await cli.gone));
}

/** What is said with what it has in a folder, where some of that may be left out */
export function leftOut(folder: SessionFolder | undefined): string | undefined {
  if (folder?.trustsRepository === false) {
    return `This folder isn't trusted, so nothing of its own is listed${folder.addDirs.length > 0 ? ', or of one that was added' : ''}.`;
  }
  return folder?.filesAlone.length ? "A folder that was added isn't trusted, so nothing of its own is listed." : undefined;
}

/** The CLI takes a name up to the first space in a message, so it can't be called by one that has a space in it */
const canBeCalled = (name: string) => !/\s/.test(name);

/**
 * What comes with the CLI and is of no use here. Whoever types one of these all the same gets what the CLI has to say to it, and
 * one of the user's own that has such a name is another
 */
const OF_NO_USE_HERE: ReadonlySet<string> = new Set([
  // They are about its own screen
  'color',
  'focus',
  'reload-plugins',
  // For whoever makes it, or has it started on another machine
  'heapdump',
  '__remote-workflow',
  'workflow-launch-exec',
  // They set the process that they are told to, which ends with the turn, or something that is chosen under the message
  'autocompact',
  'auto-mode-setup',
  'effort',
  'fast',
  'output-style',
  'reload-skills',
  // They are for a session that stays open
  'list-agents',
  'loop',
  // The app starts another chat for it
  'clear',
]);

export async function skillsIn(folder: SessionFolder | undefined, signal: AbortSignal): Promise<FoundSkills> {
  const { inventory } = await inventoryIn(folder, signal);
  return {
    skills: inventory.commands
      .filter(({ name, builtin }) => canBeCalled(name) && !(builtin && OF_NO_USE_HERE.has(name)))
      .map(({ name, description, argumentHint }) => ({ name, description, ...(argumentHint && { usage: argumentHint }) })),
    without: leftOut(folder),
  };
}
