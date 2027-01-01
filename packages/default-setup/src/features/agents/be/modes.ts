// The modes of an agent, each by its id or by what an agent is set to.
import { isDeepStrictEqual } from 'node:util';
import type { AgentMode, AgentProvider } from './provider.ts';

/** The mode of that id, where the agent has one */
export const modeCalled = ({ modes }: AgentProvider, id: string | undefined): AgentMode | undefined => modes.find((mode) => mode.id === id);

/** The one in which it plans, where it has one */
export const planningModeOf = ({ modes }: AgentProvider): AgentMode | undefined => modes.find(({ plans }) => plans);

/**
 * The mode an agent is in that is set to `settings`. Wherever these have it plan it is in the one for that, whatever the others are, for
 * it changes nothing until its plan is approved. None where one of them was set by itself to what no mode has it at
 */
export function modeWith(provider: AgentProvider, settings: Record<string, unknown>): AgentMode | undefined {
  const isSetTo = (its: Readonly<Record<string, unknown>>) =>
    Object.entries(its).every(([name, value]) => isDeepStrictEqual(settings[name], value));
  const planning = planningModeOf(provider);
  return planning?.plans && isSetTo(planning.plans) ? planning : provider.modes.find((mode) => isSetTo(mode.settings));
}
