// What Claude Code has in a folder, as it says before it is told anything: what a message may begin with there, and its agents.
import { describeEnd, hearLines, startAgent } from '../../agent-process.ts';
import type { FoundSkills, SessionFolder } from '../../provider.ts';
import { assertNewEnough } from '../../versions.ts';
import { claude, claudeEnv, foldersFor, INITIALIZE, NO_HOOKS, sourcesFor, STREAMING } from './program.ts';
import type { ClaudeLine, ControlResponseLine, Inventory } from './protocol.ts';

/**
 * Asks it. No hook runs for that, and no server. What else a folder may name is a program that has a key for it, which it runs
 * only where its user trusts the folder. Without one it says what its user has
 */
export async function inventoryIn(folder: SessionFolder | undefined, signal: AbortSignal): Promise<Inventory> {
  const at = folder ?? { cwd: undefined, trustsRepository: false, addDirs: [], filesAlone: [] };
  const args = [...STREAMING, ...sourcesFor(at), ...NO_HOOKS, '--strict-mcp-config', ...foldersFor(at)];
  const cli = await startAgent(claude, args, { cwd: at.cwd, env: claudeEnv, signal });
  const callOff = cli.endUnlessWorking();
  let answer: ControlResponseLine['response'] | undefined;
  cli.write(INITIALIZE);
  await hearLines(claude, cli, (line: ClaudeLine) => {
    if (line.type !== 'control_response') return;
    answer = line.response;
    void cli.close();
  });
  callOff();
  signal.throwIfAborted();
  const inventory = answer?.subtype === 'success' ? (answer.response as unknown as Inventory) : undefined;
  await assertNewEnough(claude, inventory?.claude_code_version, signal);
  if (inventory) return inventory;
  throw new Error(answer?.subtype === 'error' ? answer.error : describeEnd(claude, await cli.gone));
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
  // They set the process that they are told to, which ends with the turn, or something that the session's panel sets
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
  const { commands } = await inventoryIn(folder, signal);
  return {
    skills: commands
      .filter(({ name, builtin }) => canBeCalled(name) && !(builtin && OF_NO_USE_HERE.has(name)))
      .map(({ name, description, argumentHint }) => ({ name, description, ...(argumentHint && { usage: argumentHint }) })),
    without: leftOut(folder),
  };
}
