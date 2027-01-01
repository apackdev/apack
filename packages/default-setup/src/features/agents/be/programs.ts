// Where each agent's program is: the path the user set for it, or where its installers put it. And what is run to start it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { settingsOf } from '#generated/settings.ts';
import { findProgram } from '#features/code/be/utils/find-program.ts';
import type { AgentProvider } from './provider.ts';

/** An agent, as far as starting its program goes */
export type AgentIdentity = Pick<AgentProvider, 'id' | 'name' | 'program'>;

/** The path to run the agent by */
export function programOf(agent: AgentIdentity): string {
  const { env, isTour } = resolveAppEnvironment();
  if (isTour) throw new Error(`A stand-in takes the place of ${agent.name} in the tour. Yours isn't started here.`);
  const set = settingsOf('agents').get().agents[agent.id]?.program?.trim();
  // A test run starts the agent its settings name and looks for no other: the one it found would act as whoever runs it
  if (env !== 'test' || (set && fs.existsSync(set))) return findProgram(agent.program, set);
  throw new Error(`A test run starts only the ${agent.name} set as its path, and ${set ? `nothing is at ${set}` : 'none is set'}`);
}

/**
 * What is run to start a program, and what that is told first. On Windows npm puts a script of the system's shell in the place of
 * one (`codex.cmd`), which Node doesn't start, and a shell would read what an agent is told as more for itself. So what the
 * script names is run: a program, or a file for Node
 */
export function startOf(program: string): { command: string; first: readonly string[] } {
  if (!/\.cmd$/i.test(program)) return { command: program, first: [] };
  const [, named] = /"%(?:~dp0|dp0%)\\([^"]+)"\s+%\*/.exec(fs.readFileSync(program, 'utf8')) ?? [];
  if (!named) throw new Error(`"${program}" doesn't say which program it starts. Set that one in Settings → Agents.`);
  const folder = path.dirname(program);
  const file = path.join(folder, ...named.split('\\'));
  if (!/\.[cm]?js$/i.test(file)) return { command: file, first: [] };
  const besideIt = path.join(folder, 'node.exe');
  return { command: fs.existsSync(besideIt) ? besideIt : 'node', first: [file] };
}
