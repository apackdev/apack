// Whether an agent is new enough, and what updates it where it isn't. How the app talks to one was recorded with the real program,
// and what an older one makes of that nobody knows: it is told nothing until it is updated.
import * as fs from 'node:fs';
import { compareVersions } from '@apackdev/sdk/utils/pure';
import { runAgent } from './agent-process.ts';
import { programOf, type AgentIdentity } from './programs.ts';

/** An agent that is older than the app works with */
export class AgentOutdated extends Error {
  /** What is wrong, for a screen that says itself what can be done about it */
  readonly what: string;
  /** What updates it, typed in a terminal */
  readonly update: string;

  constructor(agent: AgentIdentity, version: string) {
    const what = `${agent.name} ${version} is too old for apack, which needs ${agent.program.oldest} or newer`;
    const update = updateOf(agent);
    super(`${what}. Update "${programOf(agent)}" with \`${update}\`, or set another in Settings → Agents.`);
    this.what = what;
    this.update = update;
  }
}

/**
 * Rejects where an agent is too old. That goes by what it `said` of itself as it was started; one that said nothing, as it may
 * have ended over something that it doesn't know yet, is asked. What names no version that can be read is no reason to refuse it
 */
export async function assertNewEnough(agent: AgentIdentity, said?: string, signal?: AbortSignal): Promise<void> {
  const [version] = /\d+\.\d+\.\d+/.exec(said ?? (await runAgent(agent, ['--version'], { signal }))) ?? [];
  // 0.0.0 is what a build calls itself that somebody made from Codex's source, however new it is
  if (version === undefined || version === '0.0.0') return;
  if (compareVersions(version, agent.program.oldest) < 0) throw new AgentOutdated(agent, version);
}

/** What brings an agent up to date is what installed it, and the folder it lies in tells whether that was Homebrew or npm */
function updateOf(agent: AgentIdentity): string {
  const { command, install } = agent.program;
  const program = programOf(agent);
  const place = fs.existsSync(program) ? fs.realpathSync(program) : program;
  const [, brewed] = /\/(?:Caskroom|Cellar)\/([^/]+)\//.exec(place) ?? [];
  if (brewed) return `brew upgrade ${brewed}`;
  return /[\\/](?:node_modules|npm)[\\/]/.test(place) ? `${install}@latest` : `${command} update`;
}
