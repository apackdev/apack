// The agents the app talks to. A new one is a folder beside these and a line here.
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { standInFor } from '#extensions/tour/be/stand-in.ts';
import type { AgentProvider } from '../provider.ts';
import { claudeCode } from './claude-code/index.ts';
import { codexAgent } from './codex/index.ts';

const AGENTS: readonly AgentProvider[] = [claudeCode, codexAgent];
const STAND_INS: readonly AgentProvider[] = AGENTS.map((agent) => standInFor(agent));

/** The agents there are, or what stands in for each while somebody is shown around */
export const agentProviders = (): readonly AgentProvider[] => (resolveAppEnvironment().isTour ? STAND_INS : AGENTS);

/** The agent of that id. One a thread or a setting names and the app does not have is refused by name */
export function providerOf(id: string): AgentProvider {
  const provider = agentProviders().find((each) => each.id === id);
  if (!provider) throw new Error(`There's no agent "${id}"`);
  return provider;
}
