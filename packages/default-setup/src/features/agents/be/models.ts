// Which model a chat's agent is on, how much that thinks and whether it is in its fast mode: what was chosen there, or else what the
// agent said that its last turn ran on, or else what it goes by where the chat works. What there is to choose from an agent is asked
// each time that somebody looks, and what it said last is kept, for a chat to be drawn with until then.
import { transact } from '#generated/ears.ts';
import { droppedWith, labelOfEffort, nameOfModel, type ModelChoice } from '../model-choice.ts';
import type { AgentModel, FoundModels } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { keepModels, modelsSaidBy } from './repository.ts';
import { folderOf, sessionFolderOf } from './session-input.ts';
import { settingsNow, type SessionMakings } from './session-settings.ts';

/** What is chosen of a model, and which */
export interface ChosenModel extends ModelChoice {
  /** By its id. An agent may know one that it doesn't list */
  model?: string;
}

/** Asks a session's agent what there is where the session works, and keeps it */
export async function findModels(session: SessionMakings, signal: AbortSignal): Promise<void> {
  const { provider } = session;
  const folder = await sessionFolderOf(session);
  const found = await providerOf(provider).modelsIn(folder, signal);
  transact(() => keepModels({ provider, folder: folder?.cwd, found }));
}

/** What is known of the models that a session's agent has. Where it was asked in other folders alone, what it goes by there is left out */
export function modelsFor(session: SessionMakings): FoundModels {
  const said = modelsSaidBy(session.provider);
  const folder = folderOf(session);
  const here = said.find((each) => each.folder === folder);
  if (here) return here.found;
  const models = said[0]?.found.models ?? [];
  return { models: models.map(({ effort: _effort, isFast: _isFast, ...model }) => model) };
}

/** What a session's agent is on */
export interface ModelNow {
  /** By its id, or as the agent calls one that it doesn't list. Absent where nothing says so yet */
  model?: string;
  /** Nobody chose it and no turn ran on it: it is what the agent said last that it goes by there, which may be another by now */
  isByItself?: true;
  /** How much it thinks, as far as anything says so, and whether somebody chose that */
  effort?: string;
  isEffortChosen: boolean;
  fast: boolean;
}

export function modelNow(session: SessionMakings): ModelNow {
  const chosen = settingsNow(session) as { model?: string; effort?: string; fast?: boolean };
  const found = modelsFor(session);
  const id = chosen.model ?? (session.model === undefined ? found.own : idOf(session.model, found));
  const model = found.models.find((each) => each.id === id);
  const effort = chosen.effort ?? session.effort ?? model?.effort;
  return {
    ...(id !== undefined && { model: id }),
    ...(chosen.model === undefined && session.model === undefined && { isByItself: true }),
    ...(effort !== undefined && { effort }),
    isEffortChosen: chosen.effort !== undefined,
    fast: (chosen.fast ?? session.fast ?? model?.isFast ?? false) && (!model || model.fast !== undefined),
  };
}

/** The one that a turn ran on, by the id it is listed with. A name that stands for whichever is the best is taken only where it is used */
function idOf(ran: string, { models, own }: FoundModels): string {
  const running = models.filter(({ id, runs = id }) => runs === ran);
  const listed = running.find(({ id }) => id === own) ?? running.find(({ standsFor }) => !standsFor) ?? running[0];
  return listed?.id ?? ran;
}

/** What a choice comes to in the settings of a session. What was chosen before stays, where the model has it */
export function settingsOfModel({ model, effort, fast }: ChosenModel, session: SessionMakings): Record<string, unknown> {
  const another = modelsFor(session).models.find(({ id }) => id === model);
  return {
    ...(model !== undefined && { model, ...droppedWith(another, settingsNow(session) as ModelChoice) }),
    ...(effort !== undefined && { effort }),
    ...(fast !== undefined && { fast }),
  };
}

/** Why a session's agent can't be on that, as far as it is known, or nothing where it can */
export function refusalOfModel({ model: id, effort, fast }: ChosenModel, session: SessionMakings): string | undefined {
  const { models, withoutFast } = modelsFor(session);
  const model = models.find((each) => each.id === (id ?? modelNow(session).model));
  if (!model) return undefined;
  if (effort && !model.efforts.includes(effort)) return `${nameOfModel(model)} has no effort “${effort}”. ${effortsOf(model)}`;
  if (fast && !model.fast) return `${nameOfModel(model)} has no fast mode`;
  return fast && withoutFast ? `${providerOf(session.provider).name} can't use fast mode here. ${withoutFast}` : undefined;
}

const effortsOf = ({ efforts }: AgentModel): string =>
  efforts.length === 0 ? 'It always thinks as much.' : `It has ${efforts.map((effort) => `\`${effort}\``).join(', ')}.`;

/** What a session's agent is on, in words: `Opus 5.5, high effort, fast mode` */
export function modelInWords(session: SessionMakings): string {
  const { model: id, effort, fast } = modelNow(session);
  if (id === undefined) return "the agent's default";
  const model = modelsFor(session).models.find((each) => each.id === id);
  const parts = [model ? nameOfModel(model) : id, effort && `${labelOfEffort(effort).toLowerCase()} effort`, fast && 'fast mode'];
  return parts.filter(Boolean).join(', ');
}
