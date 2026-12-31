// What is chosen of a model beside which one it is: how much it thinks, and whether it is in its fast mode. The pickers under the
// message go by it, and so do the commands that are typed.
import type { ModelNow } from './be/models.ts';
import type { AgentModel } from './be/provider.ts';

export interface ModelChoice {
  /** One of the model's efforts. `null` is however much it thinks where nobody says */
  effort?: string | null;
  /** `null` leaves it to the agent, which has some models be fast by themselves */
  fast?: boolean | null;
}

/** What of a choice has to go with another model, as that hasn't got it. One that its agent doesn't list may have anything */
export function droppedWith(model: Pick<AgentModel, 'efforts' | 'fast'> | undefined, { effort, fast }: ModelChoice): ModelChoice {
  if (!model) return {};
  return {
    ...(effort && !model.efforts.includes(effort) && { effort: null }),
    ...(fast && !model.fast && { fast: null }),
  };
}

/** What a model is called where it is said which one answers. One that stands for another is called what that is */
export const nameOfModel = ({ standsFor, label }: AgentModel): string => standsFor ?? label;

/** How much a model thinks where nobody chooses, as far as that is known */
export const effortByItself = (model: AgentModel, { effort, isEffortChosen }: ModelNow): string | undefined =>
  model.effort ?? (isEffortChosen ? undefined : effort);

const EFFORTS: Readonly<Record<string, string>> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
};

/** What an effort is shown as. One that has no name here is shown by the agent's own */
export const labelOfEffort = (effort: string): string => EFFORTS[effort] ?? effort;
