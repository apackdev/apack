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
  /** How the agent works. Not known yet as the window opens, or as it goes to another chat */
  chosen: () => Chosen | undefined;
  /** What that one has to choose from, as it said last */
  found: () => FoundModels;
  /** Asks it what it has by now, and answers whether that is still the agent a message goes to */
  look: () => Promise<boolean>;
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
type Typed = ({ choice: Choice; said: string } | { picker: 'model' | 'mode' } | { refusal: string }) & {
  /** It comes of what the agent said last, which may be something else by now */
  isOfLast?: true;
};

/**
 * What is chosen from within the message, by its commands and by the key that takes the next mode. It is chosen as the pickers below
 * it do that, or the user is told why it can't be
 */
export function useTypedChoices({ chosen, found, look, choose, open }: ChosenWith) {
  const agents = useFeature('agents').view.agents();
  const nameOf = useAgentName();
  /** The mode that the key took last, and what was known as it did. Until it is known that the agent is in that one, the next follows it */
  let taken: { mode: string; since: Chosen } | undefined;

  function among(): Among | undefined {
    const now = chosen();
    const modes = agents.data?.find(({ id }) => id === now?.agent)?.modes ?? [];
    return now && { agent: nameOf(now.agent), chosen: now, modes, found: found() };
  }

  /** What comes of something typed. Where that goes by what the agent said last, it is asked first: its user may have changed that */
  async function judge(typed: (all: Among) => Typed): Promise<Typed | undefined> {
    const all = among();
    const first = all && typed(all);
    if (!first?.isOfLast) return first;
    if (!(await look())) return undefined;
    const now = among();
    return now && typed(now);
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
    carryOut: async (command: ChoiceCommand, typed: string): Promise<boolean> => take(await judge((all) => COMMANDS[command](typed, all))),

    takeNextMode(): void {
      const all = among();
      if (!all) return;
      const following = modesAfter(taken?.since === all.chosen ? taken.mode : all.chosen.mode, all.modes);
      const isThere = ({ id }: ModeInfo) => all.found.withoutModes?.[id] === undefined;
      const next = following.find(isThere);
      // What is passed over it may be able to be in by now. The next press goes by what it says
      if (following[0] && following[0] !== next) void look();
      if (next && take(intoMode(next, all))) taken = { mode: next.id, since: all.chosen };
    },

    /** The mode for something that is to be planned, by its id, where that can be said now. A turn under way stays in its own */
    async modeToPlanIn(): Promise<string | undefined> {
      const typed = await judge(intoPlanning);
      if (typed && 'choice' in typed) return typed.choice.mode;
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
    const id = named?.id ?? (isNamed(typed, 'default') ? own : typed);
    if (id === undefined) return { picker: 'model', isOfLast: true };
    const model = models.find((each) => each.id === id);
    return { choice: { model: id, ...droppedWith(model, chosen) }, said: `Model: ${model ? nameOfModel(model) : id}` };
  },

  effort(typed, { agent, chosen, found }) {
    if (!typed) return { picker: 'model' };
    if (isNamed(typed, 'default', 'auto')) return { choice: { effort: null }, said: 'Effort: Default' };
    const known = found.models.flatMap(({ efforts }) => efforts);
    const effort = known.find((each) => isNamed(typed, each, labelOfEffort(each))) ?? typed;
    const refusal = refusalOfChoice({ effort }, found, chosen, agent);
    return refusal === undefined ? { choice: { effort }, said: `Effort: ${labelOfEffort(effort)}` } : { refusal, isOfLast: true };
  },

  fast(typed, { agent, chosen, found }) {
    if (typed && !isNamed(typed, 'on', 'off')) return { refusal: 'Fast mode is either “on” or “off”.' };
    const fast = typed ? isNamed(typed, 'on') : !chosen.fast;
    const refusal = refusalOfChoice({ fast }, found, chosen, agent);
    return refusal === undefined ? { choice: { fast }, said: `Fast mode: ${fast ? 'On' : 'Off'}` } : { refusal, isOfLast: true };
  },

  permissions(typed, among) {
    if (!typed) return { picker: 'mode' };
    const { agent, modes } = among;
    const mode = modes.find(({ id, label }) => isNamed(typed, id, label));
    if (mode) return intoMode(mode, among);
    const names = new Intl.ListFormat('en').format(modes.map(({ label }) => label));
    return { refusal: `${agent} has no mode “${typed}”. It has ${names}.` };
  },

  plan: (_typed, among) => intoPlanning(among),
};

function intoMode({ id, label }: ModeInfo, { agent, chosen, modes, found }: Among): Typed {
  if (chosen.isModeHeld) {
    const held = modes.find((mode) => mode.id === chosen.mode)?.label ?? 'Custom';
    return { refusal: `${agent} works on a goal. Until it is done, it stays in “${held}”. Type “/goal pause” to choose its mode.` };
  }
  const why = found.withoutModes?.[id];
  if (why !== undefined) return { refusal: `${agent} can't be in “${label}” here. ${why}`, isOfLast: true };
  return { choice: { mode: id }, said: `Mode: ${label}` };
}

const intoPlanning = (among: Among): Typed =>
  intoMode(
    among.modes.find(({ plans }) => plans)!,
    among,
  );

/**
 * The modes that the key takes one after another from the one called `now` on. What does everything unasked is to be chosen for itself:
 * it answers what is asked by then
 */
function modesAfter(now: string | undefined, modes: readonly ModeInfo[]): ModeInfo[] {
  const inTurn = modes.filter(({ unasked }) => !unasked);
  const at = inTurn.findIndex(({ id }) => id === now);
  return [...inTurn.slice(at + 1), ...inTurn.slice(0, Math.max(at, 0))];
}
