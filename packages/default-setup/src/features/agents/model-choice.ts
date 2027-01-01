// What is chosen of an agent's models: which one it is, how much that thinks, and whether it is in its fast mode. The backend goes by
// it, and in a window whatever a model is chosen with.
import type { ModelNow } from './be/models.ts';
import type { AgentModel, FoundModels } from './be/provider.ts';

export interface ModelChoice {
  /** One of the model's efforts. `null` is however much it thinks where nobody says */
  effort?: string | null;
  /** `null` leaves it to the agent, which has some models be fast by themselves */
  fast?: boolean | null;
}

/** What is chosen of a model, and which */
export interface ChosenModel extends ModelChoice {
  /** By its id. An agent may know one that it doesn't list */
  model?: string;
}

/** What of a choice has to go with another model, as that hasn't got it. One that its agent doesn't list may have anything */
export function droppedWith(model: Pick<AgentModel, 'efforts' | 'fast'> | undefined, { effort, fast }: ModelChoice): ModelChoice {
  if (!model) return {};
  return {
    ...(effort && !model.efforts.includes(effort) && { effort: null }),
    ...(fast && !model.fast && { fast: null }),
  };
}

/** Why an agent can't be on that, as far as it is known, or nothing where it can */
export function refusalOfChoice(
  { model: id, effort, fast }: ChosenModel,
  { models, withoutFast }: FoundModels,
  { model: now }: Pick<ModelNow, 'model'>,
  agent: string,
): string | undefined {
  const model = models.find((each) => each.id === (id ?? now));
  if (!model) return undefined;
  const name = nameOfModel(model);
  if (effort && !model.efforts.includes(effort)) return `${name} has no effort “${labelOfEffort(effort)}”. ${effortsOf(model)}`;
  if (fast && !model.fast) return noFastMode(model);
  return fast && withoutFast ? `${agent} can't use fast mode here. ${withoutFast}` : undefined;
}

export const noFastMode = (model: AgentModel): string => `${nameOfModel(model)} has no fast mode.`;

const effortsOf = ({ efforts }: AgentModel): string =>
  efforts.length > 0 ? `It has ${new Intl.ListFormat('en').format(efforts.map(labelOfEffort))}.` : 'It always thinks as much.';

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
