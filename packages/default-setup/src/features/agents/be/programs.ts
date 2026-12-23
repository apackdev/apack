// Where each agent's program is: the path the user set for it, or where its installers put it.
import * as fs from 'node:fs';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { featureSettings } from '#generated/settings.ts';
import { findProgram, testProgram, type ProgramTest } from '#features/code/be/utils/find-program.ts';
import type { AgentProvider } from './provider.ts';

/** An agent, as far as starting its program goes */
export type AgentIdentity = Pick<AgentProvider, 'id' | 'name' | 'program'>;

/** The path to run the agent by */
export async function programOf(agent: AgentIdentity): Promise<string> {
  const set = featureSettings.forFeature('agents').get().agents[agent.id]?.program?.trim();
  if (resolveAppEnvironment().env !== 'test') return findProgram(agent.program, set);
  // A test run starts the agent its settings name and looks for no other: the one it found would act as whoever runs it
  if (set && fs.existsSync(set)) return set;
  throw new Error(`A test run starts only the ${agent.name} set as its path, and ${set ? `nothing is at ${set}` : 'none is set'}`);
}

/** Whether the agent is installed and runs */
export function testProgramOf(agent: AgentIdentity): Promise<ProgramTest> {
  return testProgram(() => programOf(agent));
}
