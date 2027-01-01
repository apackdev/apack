// The models that Codex offers, and what a turn runs on. Its server lists them, and leaves it to whoever starts a turn to say with
// each how fast that is to be: its own terminal goes by what is configured, and else by what the model is meant for. The server
// also keeps what a thread was last told, so what nobody chooses any more has to be said too. All of that is settled here.
import { valueAt } from '../../key-path.ts';
import type { AgentModel, FoundModels, RunsOn, SessionFolder } from '../../provider.ts';
import { connect, type AppServer } from './app-server.ts';
import { layersIn } from './named.ts';
import type { CodexModel } from './protocol.ts';

/** The most it lists at once */
const LIMIT = 100;

/** What it calls the speeds: that of a model's fast mode, the usual one, and one that is slower and takes less, which any model has */
const FAST = 'priority';
const USUAL = 'default';
const SLOW = 'flex';

const NO_FAST = 'The setting `features.fast_mode` of Codex turns it off.';

/** What there is in a folder, and what is configured there, by its user or by the repository where that is trusted */
interface Offer {
  models: CodexModel[];
  model?: string;
  effort?: string;
  /** How fast, by one of the words above or another that the model has. None where nothing says so */
  speed?: string;
  hasFast: boolean;
}

/** What a turn is told of that. Without a model it goes on with the one its thread is on */
export interface Run {
  model?: string;
  effort?: string;
  /** Null is the usual speed */
  serviceTier: string | null;
}

export async function readOffer(server: AppServer, folder: Pick<SessionFolder, 'cwd' | 'trustsRepository'> | undefined): Promise<Offer> {
  const [{ data: models }, layers] = await Promise.all([
    server.request('model/list', { limit: LIMIT, includeHidden: true }),
    layersIn(server, folder),
  ]);
  const configured = <Value>(key: string) =>
    layers.map(({ config }) => valueAt(config, key) as Value | null | undefined).find((value) => value !== undefined && value !== null);
  const speed = configured<string>('service_tier') ?? (configured<boolean>('notice.fast_default_opt_out') ? USUAL : undefined);
  return {
    models,
    model: configured<string>('model'),
    effort: configured<string>('model_reasoning_effort'),
    speed: speed === 'fast' ? FAST : speed,
    hasFast: configured<boolean>('features.fast_mode') !== false,
  };
}

export async function modelsIn(folder: SessionFolder | undefined): Promise<FoundModels> {
  const offer = await readOffer(await connect(), folder);
  const own = offer.model ?? offer.models.find(({ isDefault }) => isDefault)?.id;
  const shown = offer.models.filter(({ id, hidden }) => !hidden || id === own);
  const isListed = own === undefined || shown.some(({ id }) => id === own);
  return {
    models: [...shown, ...(isListed ? [] : [unlisted(own, shown)])].map((model) => modelOf(offer, model)),
    ...(own !== undefined && { own }),
    ...(!offer.hasFast && { withoutFast: NO_FAST }),
  };
}

/**
 * What a model is offered with that is configured and that Codex doesn't list, such as one of a server of its user's own. Which efforts
 * it has nobody says, and Codex asks it on whichever it is told: here on those that all of the others have
 */
const unlisted = (id: string, [first, ...others]: CodexModel[]): CodexModel => ({
  id,
  supportedReasoningEfforts: (first?.supportedReasoningEfforts ?? []).filter(({ reasoningEffort }) =>
    others.every((other) => effortsOf(other).includes(reasoningEffort)),
  ),
});

function modelOf(offer: Offer, model: CodexModel): AgentModel {
  const { id, displayName, description } = model;
  const effort = effortOf(offer, model);
  const fast = model.serviceTiers?.find((tier) => tier.id === FAST);
  return {
    id,
    label: displayName || id,
    ...(description && { description }),
    efforts: effortsOf(model),
    ...(effort !== undefined && { effort }),
    ...(fast && { fast: fast.description }),
    ...(speedOf(offer, model) === FAST && { isFast: true as const }),
  };
}

const effortsOf = ({ supportedReasoningEfforts = [] }: CodexModel) =>
  supportedReasoningEfforts.map(({ reasoningEffort }) => reasoningEffort);

/** How much a model thinks where nobody chose. Of one that is configured and that it lacks, Codex makes another, and doesn't say which */
function effortOf({ effort }: Offer, model: CodexModel): string | undefined {
  if (effort === undefined) return model.defaultReasoningEffort;
  return effortsOf(model).includes(effort) ? effort : undefined;
}

/**
 * How fast a model is to answer where nobody chose, as its terminal has it. One that isn't listed is told whatever is configured, for
 * Codex leaves out itself what it doesn't know that to have
 */
function speedOf({ speed, hasFast }: Offer, model: CodexModel | undefined): string | null {
  if (speed === SLOW) return SLOW;
  const wanted = speed ?? model?.defaultServiceTier ?? USUAL;
  const has = !model || model.serviceTiers?.some(({ id }) => id === wanted);
  return wanted !== USUAL && has && (wanted !== FAST || hasFast) ? wanted : null;
}

/** What a turn is told to run on, of what is `chosen` and the rest, and what that comes to for the user */
export function runOf(offer: Offer, chosen: { model?: string; effort?: string; fast?: boolean }): { run: Run; runsOn: RunsOn } {
  const model = offer.models.find(({ id }) => id === chosen.model);
  const known = model ? effortOf(offer, model) : undefined;
  const why = chosen.fast ? whyNotFast(offer, model) : undefined;
  const serviceTier = chosen.fast === undefined ? speedOf(offer, model) : chosen.fast && !why ? FAST : null;
  return {
    run: { model: chosen.model, effort: chosen.effort ?? offer.effort ?? known, serviceTier },
    runsOn: {
      model: chosen.model,
      effort: chosen.effort ?? known,
      // Of one that isn't listed nobody knows what came of it
      ...((model || chosen.fast !== undefined) && { fast: serviceTier === FAST }),
      ...(why !== undefined && { withoutFast: why }),
    },
  };
}

function whyNotFast({ hasFast }: Offer, model: CodexModel | undefined): string | undefined {
  if (!hasFast) return NO_FAST;
  return model?.serviceTiers?.some(({ id }) => id === FAST) ? undefined : 'The model it is on has none.';
}
