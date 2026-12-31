import { notify } from '@apackdev/sdk/fe';
import { announce } from '@apackdev/ui/composables/announce';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Choice } from '#features/agents/be/agents.ts';
import type { FoundModels } from '#features/agents/be/provider.ts';
import type { Chosen, ModeInfo } from '#features/agents/be/views.ts';
import { droppedWith, labelOfEffort, nameOfModel, refusalOfChoice } from '#features/agents/model-choice.ts';
import { useFeature } from '#generated/fe.ts';
import type { ChatCommandName } from '../../../chat-commands.ts';

/** The commands of the chat that choose something */
export type ChoiceCommand = Exclude<ChatCommandName, 'new' | 'clear'>;

/** Where something is chosen, and how */
interface ChosenWith {
  /** How the agent works. Not known yet as the window opens */
  chosen: () => Chosen | undefined;
  /** What that one has to choose from */
  found: () => FoundModels;
  isWorking: () => boolean;
  choose: (choice: Choice) => void;
  /** Shows what there is to choose from */
  open: (picker: 'model' | 'mode') => void;
}

/** What there is to choose from where something is typed */
interface Among {
  /** What the agent is called */
  agent: string;
  chosen: Chosen;
  modes: readonly ModeInfo[];
  found: FoundModels;
}

/** What comes of it: a choice, and what is said of that; what shows which there are; or why it can't be */
type Typed = { choice: Choice; said: string } | { picker: 'model' | 'mode' } | { refusal: string };

/**
 * What is chosen from within the message, by its commands and by the key that takes the next mode. It is chosen as the pickers below
 * it do that, or the user is told why it can't be
 */
export function useTypedChoices({ chosen, found, isWorking, choose, open }: ChosenWith) {
  const agents = useFeature('agents').view.agents();
  const nameOf = useAgentName();

  function among(): Among | undefined {
    const now = chosen();
    const modes = agents.data?.find(({ id }) => id === now?.agent)?.modes ?? [];
    return now && { agent: nameOf(now.agent), chosen: now, modes, found: found() };
  }

  /** Whether it is so now */
  function take(typed: Typed | undefined): boolean {
    if (!typed) return false;
    if ('refusal' in typed) {
      notify({ kind: 'warning', title: "Couldn't choose that", text: typed.refusal });
      return false;
    }
    if ('picker' in typed) open(typed.picker);
    else {
      choose(typed.choice);
      announce(typed.said);
    }
    return true;
  }

  return {
    /** Does what a command says that `typed` follows, and answers whether that is done */
    carryOut(command: ChoiceCommand, typed: string): boolean {
      const all = among();
      return take(all && COMMANDS[command](typed, all));
    },

    takeNextMode(): void {
      const all = among();
      take(all && nextMode(all));
    },

    /** The mode for something that is to be planned, by its id, where that can be said now */
    modeToPlanIn(): string | undefined {
      const all = among();
      if (!all) return undefined;
      const planning = all.modes.find(({ plans }) => plans)!;
      // It would plan the rest of what it does first, and carry this out unplanned after that
      const waits = isWorking() && planning.atOnce && planning.id !== all.chosen.mode;
      const typed = waits
        ? { refusal: `${all.agent} is at work, and would go into “${planning.label}” with that. Wait until it is done, or stop it first.` }
        : intoMode(planning, all);
      if (!('refusal' in typed)) return planning.id;
      take(typed);
      return undefined;
    },
  };
}

const isNamed = (typed: string, ...names: readonly string[]) => names.some((name) => name.toLowerCase() === typed.toLowerCase());

const COMMANDS: Readonly<Record<ChoiceCommand, (typed: string, among: Among) => Typed>> = {
  model(typed, { chosen, found: { models, own } }) {
    if (!typed) return { picker: 'model' };
    const named = models.find(({ id }) => isNamed(typed, id)) ?? models.find(({ label }) => isNamed(typed, label));
    // An agent may know one that it doesn't list
    const id = named?.id ?? (isNamed(typed, 'default') ? own : undefined) ?? typed;
    const model = models.find((each) => each.id === id);
    return { choice: { model: id, ...droppedWith(model, chosen) }, said: `Model: ${model ? nameOfModel(model) : id}` };
  },

  effort(typed, { agent, chosen, found }) {
    if (!typed) return { picker: 'model' };
    if (isNamed(typed, 'default', 'auto')) return { choice: { effort: null }, said: 'Effort: Default' };
    const known = found.models.flatMap(({ efforts }) => efforts);
    const effort = known.find((each) => isNamed(typed, each, labelOfEffort(each))) ?? typed;
    const refusal = refusalOfChoice({ effort }, found, chosen, agent);
    return refusal === undefined ? { choice: { effort }, said: `Effort: ${labelOfEffort(effort)}` } : { refusal };
  },

  fast(typed, { agent, chosen, found }) {
    if (typed && !isNamed(typed, 'on', 'off')) return { refusal: 'Fast mode is either “on” or “off”.' };
    const fast = typed ? isNamed(typed, 'on') : !chosen.fast;
    const refusal = refusalOfChoice({ fast }, found, chosen, agent);
    return refusal === undefined ? { choice: { fast }, said: `Fast mode: ${fast ? 'On' : 'Off'}` } : { refusal };
  },

  permissions(typed, among) {
    if (!typed) return { picker: 'mode' };
    const { agent, modes } = among;
    const mode = modes.find(({ id, label }) => isNamed(typed, id, label));
    if (mode) return intoMode(mode, among);
    const names = new Intl.ListFormat('en').format(modes.map(({ label }) => label));
    return { refusal: `${agent} has no mode “${typed}”. It has ${names}.` };
  },

  plan: (_typed, among) =>
    intoMode(
      among.modes.find(({ plans }) => plans)!,
      among,
    ),
};

function intoMode({ id, label }: ModeInfo, { agent, chosen, modes, found }: Among): Typed {
  if (chosen.isModeHeld) {
    const held = modes.find((mode) => mode.id === chosen.mode)!.label;
    return { refusal: `${agent} works on a goal. Until it is done, it stays in “${held}”. Type “/goal pause” to choose its mode.` };
  }
  const why = found.withoutModes?.[id];
  return why === undefined ? { choice: { mode: id }, said: `Mode: ${label}` } : { refusal: `${agent} can't be in “${label}” here. ${why}` };
}

/** The mode after the one it is in. What does everything unasked is to be chosen for itself: it answers what is asked by then */
function nextMode(among: Among): Typed | undefined {
  const { chosen, modes, found } = among;
  const inTurn = modes.filter(({ id, unasked }) => !unasked && found.withoutModes?.[id] === undefined);
  const next = inTurn[(inTurn.findIndex(({ id }) => id === chosen.mode) + 1) % inTurn.length];
  return next && next.id !== chosen.mode ? intoMode(next, among) : undefined;
}
