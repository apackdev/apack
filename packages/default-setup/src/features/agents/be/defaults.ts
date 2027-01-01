// What is meant where nobody said it: which agent, how that one works, and in which folder.
import { afterCommit } from '@apackdev/sdk/ears';
import { tell } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { modeCalled, modeWith } from './modes.ts';
import type { AgentMode, AgentProvider } from './provider.ts';
import { agentProviders } from './providers/index.ts';
import { lastAgent } from './repository.ts';
import { settingsOf as withDefaults } from './settings-schema.ts';

const settings = () => settingsOf('agents').get();

/** The agent a new thread talks to: the one that was chosen for them, or else the one that was talked to last */
export const agentOfNewThreads = (): AgentProvider => firstThatIsOn(settings().defaultAgent, lastAgent());

/** The agent that gives short answers: the one that was chosen for them, or else the one of new threads */
export const agentOfShortAnswers = (): AgentProvider => firstThatIsOn(settings().oneOffAgent, settings().defaultAgent, lastAgent());

/** What an agent is set to in a thread that it is new in: all that the user had new threads start with */
export function settingsOfNewThreads(provider: AgentProvider): Record<string, unknown> {
  const { mode, model, effort, fast } = settings().agents[provider.id] ?? {};
  return {
    ...modeCalled(provider, mode)?.settings,
    ...(model && { model }),
    ...(effort && { effort }),
    ...(fast !== undefined && { fast }),
  };
}

/** The mode it is in there */
export const modeOfNewThreads = (provider: AgentProvider): AgentMode => modeSetTo(provider, settingsOfNewThreads(provider));

/** The mode in which an agent carries out a plan where nobody says: the one of new threads, or its own where that one plans */
export function modeForPlans(provider: AgentProvider): AgentMode {
  const ofNewThreads = modeOfNewThreads(provider);
  return ofNewThreads.plans ? modeSetTo(provider, {}) : ofNewThreads;
}

const modeSetTo = (provider: AgentProvider, changed: Record<string, unknown>): AgentMode =>
  modeWith(provider, withDefaults(provider.settings, changed))!;

/** Has the app work in a folder the user chose from now on: it opens in Code, and new threads work in the one open there */
export function workFrom(folder: string): void {
  afterCommit(() => tell('code', { type: 'SET_BASE_DIRECTORY', path: folder }));
}

/** The first of them the app has and the user has not turned off, or else whichever there is */
function firstThatIsOn(...ids: Array<string | undefined>): AgentProvider {
  const { agents } = settings();
  const on = agentProviders().filter(({ id }) => !agents[id]?.off);
  const named = ids.flatMap((id) => on.find((provider) => provider.id === id) ?? []);
  return named[0] ?? on[0] ?? agentProviders()[0];
}
