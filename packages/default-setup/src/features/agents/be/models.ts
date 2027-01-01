// Which model a chat's agent is on, how much that thinks and whether it is in its fast mode: what was chosen there, or else what the
// agent said that its last turn ran on, or else what it goes by where the chat works. What there is to choose from an agent is asked
// each time that somebody looks, and what it said last is kept, for a chat to be drawn with until then.
import { transact } from '#generated/ears.ts';
import { droppedWith, labelOfEffort, nameOfModel, refusalOfChoice, type ChosenModel, type ModelChoice } from '../model-choice.ts';
import type { FoundModels } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { keepModels, modelsSaidBy } from './repository.ts';
import { folderOf, sessionFolderOf } from './session-input.ts';
import { settingsNow, type SessionMakings } from './session-settings.ts';

/** Asks a session's agent what there is where the session works, and keeps it */
export async function findModels(session: SessionMakings, signal: AbortSignal): Promise<void> {
  const { provider } = session;
  const folder = await sessionFolderOf(session);
  const found = await providerOf(provider).modelsIn(folder, signal);
  transact(() => keepModels({ provider, folder: folder?.cwd, found }));
}

/** What is known of the models that an agent has in a folder */
export interface KnownModels extends FoundModels {
  /** It was not asked there lately. These are those that it has in another folder, or none, and what it can't have here is not known */
  isFromElsewhere?: true;
}

/** What is known of the models that a session's agent has. Where it was asked in other folders alone, what it goes by there is left out */
export function modelsFor(session: SessionMakings): KnownModels {
  const said = modelsSaidBy(session.provider);
  const folder = folderOf(session);
  const here = said.find((each) => each.folder === folder);
  if (here) return here.found;
  const models = said[0]?.found.models ?? [];
  return { models: models.map(({ effort: _effort, isFast: _isFast, ...model }) => model), isFromElsewhere: true };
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
export const refusalOfModel = (choice: ChosenModel, session: SessionMakings): string | undefined =>
  refusalOfChoice(choice, modelsFor(session), modelNow(session), providerOf(session.provider).name);

/** What a session's agent is on, in words: `Opus 5.5, high effort, fast mode` */
export function modelInWords(session: SessionMakings): string {
  const { model: id, effort, fast } = modelNow(session);
  if (id === undefined) return "the agent's default";
  const model = modelsFor(session).models.find((each) => each.id === id);
  const parts = [model ? nameOfModel(model) : id, effort && `${labelOfEffort(effort).toLowerCase()} effort`, fast && 'fast mode'];
  return parts.filter(Boolean).join(', ');
}
