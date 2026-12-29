// Where each agent's program is: the path the user set for it, or where its installers put it.
import * as fs from 'node:fs';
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
