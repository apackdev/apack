// The agents the app talks to. A new one is a folder beside these and a line here.
import type { AgentProvider } from '../provider.ts';
import { claudeCode } from './claude-code/index.ts';
import { codexAgent } from './codex/index.ts';

export const PROVIDERS: readonly AgentProvider[] = [claudeCode, codexAgent];

/** The agent of that id. One a thread or a setting names and the app does not have is refused by name */
export function providerOf(id: string): AgentProvider {
  const provider = PROVIDERS.find((each) => each.id === id);
  if (!provider) throw new Error(`There is no agent "${id}"`);
  return provider;
}
