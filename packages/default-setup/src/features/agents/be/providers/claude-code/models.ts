// The models that Claude Code has in a folder, and what it goes by there, as it says once it is started: the short names it has
// for them, how much each can think, and whether it can be in its fast mode, or in the one that has a second model check it.
import type { AgentModel, FoundModels, RunsOn, SessionFolder } from '../../provider.ts';
import { contentOf, inventoryIn } from './inventory.ts';
import { settingsGiven, WHAT_HOLDS } from './program.ts';
import type { ListedModel, SettingsAnswer, SpeedSaid } from './protocol.ts';
import { AUTO } from './settings.ts';

/** What its fast mode gives and takes, by its documentation */
const FAST = 'Answers faster, and costs more: no plan covers it, so it takes usage credits.';

/** Why it can't be in that, by the word it has for each reason. It has more of them, for where it doesn't know */
const WITHOUT_FAST: Readonly<Record<string, string>> = {
  free: 'It needs a paid plan.',
  preference: 'It is turned off for your account or your organization.',
  extra_usage_disabled: 'It needs usage credits, which are turned on at claude.ai, in Settings under Usage.',
  not_first_party: "Only Anthropic's own API has it.",
  disabled_by_env: 'CLAUDE_CODE_DISABLE_FAST_MODE turns it off.',
  model_not_allowed: 'None of the models you may use has it.',
};

export async function modelsIn(folder: SessionFolder | undefined, signal: AbortSignal): Promise<FoundModels> {
  const { inventory, answers } = await inventoryIn(folder, signal, {
    // Why it can't be in its fast mode it says only where it is told to be
    settings: settingsGiven({ disableAllHooks: true, fastMode: true }),
    also: { holds: WHAT_HOLDS, auto: { subtype: 'set_permission_mode', mode: AUTO } },
  });
  const { effective, applied } = contentOf<SettingsAnswer>(answers.holds);
  const isApplied = ({ resolvedModel }: ListedModel) => resolvedModel === applied.model;
  const candidates = inventory.models.filter(isApplied);
  const own = candidates.find(({ value }) => value === effective.model) ?? candidates[0];
  const withoutFast = WITHOUT_FAST[inventory.fast_mode_disabled_reason ?? ''];
  return {
    models: inventory.models.map((model) => ({
      ...modelOf(model, inventory.models),
      ...(isApplied(model) && applied.effort && { effort: applied.effort }),
    })),
    ...(own && { own: own.value }),
    ...(withoutFast && { withoutFast }),
    ...(answers.auto.subtype === 'error' && { withoutModes: { [AUTO]: whyNotInto(answers.auto.error) } }),
  };
}

/** What it calls the one that is whichever its maker takes for the best to begin with */
const DEFAULT = 'default';

function modelOf(listed: ListedModel, all: readonly ListedModel[]): AgentModel {
  const { value, resolvedModel: runs, supportedEffortLevels = [], supportsFastMode } = listed;
  // Any other is called by what it is
  const meant = value === DEFAULT ? all.find((each) => each.value !== DEFAULT && each.resolvedModel === runs) : undefined;
  return {
    id: value,
    ...namesOf(listed),
    ...(runs !== undefined && runs !== value && { runs }),
    ...(meant && { standsFor: namesOf(meant).label }),
    efforts: supportedEffortLevels,
    ...(supportsFastMode && { fast: FAST }),
  };
}

/** Called by a short name, it says its whole one before what it is good for: `Opus 5.5 · Best for …` of `Opus` */
function namesOf({ displayName, description }: ListedModel): { label: string; description: string } {
  const [name, ...rest] = description.split(' · ');
  if (rest.length === 0 || !name.startsWith(`${displayName} `)) return { label: displayName, description };
  return { label: name, description: rest.join(' · ') };
}

/** Why it can't be in a mode, of what it says as it is told to: `Cannot set permission mode to auto: …` */
function whyNotInto(error: string): string {
  const why = error.slice(error.indexOf(': ') + 2);
  return `${why[0].toUpperCase()}${why.slice(1)}.`;
}

/** What a turn says of its speed, where it was set to be fast or wasn't. At a limit it is so again after a while */
export function speedOf({ fast_mode_state: state, fast_mode_disabled_reason: reason }: SpeedSaid, isSet: boolean): RunsOn {
  // It is still to find out
  if (state === undefined || reason === 'pending') return {};
  if (state !== 'off') return { fast: true };
  if (!isSet) return { fast: false };
  const why = reason === undefined ? 'The model it is on has none.' : (WITHOUT_FAST[reason] ?? "It doesn't say why.");
  return { fast: false, withoutFast: why };
}
