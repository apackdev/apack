// Which agent is meant where nobody named one.
import { featureSettings } from '#generated/settings.ts';
import type { AgentProvider } from './provider.ts';
import { PROVIDERS } from './providers/index.ts';
import { lastAgent } from './repository.ts';

const settings = () => featureSettings.forFeature('agents').get();

/** The agent a new thread talks to: the one that was chosen for them, or else the one that was talked to last */
export const agentOfNewThreads = (): AgentProvider => firstThatIsOn(settings().defaultAgent, lastAgent());

/** The agent that gives short answers: the one that was chosen for them, or else the one of new threads */
export const agentOfShortAnswers = (): AgentProvider => firstThatIsOn(settings().oneOffAgent, settings().defaultAgent, lastAgent());

/** The first of them the app has and the user has not turned off, or else whichever there is */
function firstThatIsOn(...ids: Array<string | undefined>): AgentProvider {
  const { agents } = settings();
  const on = PROVIDERS.filter(({ id }) => !agents[id]?.off);
  const named = ids.flatMap((id) => on.find((provider) => provider.id === id) ?? []);
  return named[0] ?? on[0] ?? PROVIDERS[0];
}
