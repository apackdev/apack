// What is meant where nobody said it: which agent, how that one works, and in which folder.
import { afterCommit } from '@apackdev/sdk/ears';
import { tell } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AgentProvider } from './provider.ts';
import { agentProviders } from './providers/index.ts';
import { lastAgent } from './repository.ts';

const settings = () => settingsOf('agents').get();

/** The agent a new thread talks to: the one that was chosen for them, or else the one that was talked to last */
export const agentOfNewThreads = (): AgentProvider => firstThatIsOn(settings().defaultAgent, lastAgent());

/** The agent that gives short answers: the one that was chosen for them, or else the one of new threads */
export const agentOfShortAnswers = (): AgentProvider => firstThatIsOn(settings().oneOffAgent, settings().defaultAgent, lastAgent());

/** Whether the next turn of a thread plans: as the thread is set to, or else as new ones start */
export const plansNext = (thread?: { plan?: boolean } | null): boolean => thread?.plan ?? settings().plansFirst;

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
