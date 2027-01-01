// `/goal`: gives a thread's agent a goal in place of the one it has, and says, holds or takes that one back.
import { transact } from '#generated/ears.ts';
import { takeGoalTurn } from './goal.ts';
import { modeCalled } from './modes.ts';
import { providerOf } from './providers/index.ts';
import { changeSession, latestTurnOf, sessionById } from './repository.ts';
import { modeAfterPlanning, modeOfItsOwn } from './session-settings.ts';
import type { CommandPlace } from './slash-commands.ts';
import { assertFree, retune, takeNext } from './turn.ts';
import type { AgentGoal } from './types.ts';
import type { AgentSession } from '../entities.ts';

/** How long one may be, in characters: it is told with every turn */
const LONGEST = 4000;

const STATES = {
  active: 'Working on this goal',
  paused: 'This goal is paused',
  reached: 'This goal was reached',
  ended: 'This goal was not reached',
} as const satisfies Record<AgentGoal['state'], string>;

const NONE = 'No goal is set.';

/** Whatever is said is a goal, but for a few words of the command's own, each where it is all that is said */
export function sayGoal(text: string, place: CommandPlace): string | void {
  const { session } = place;
  const goal = sessionById(session)!.goal;
  const change = (to: AgentGoal | undefined) =>
    transact(() => {
      changeSession(session, { goal: to });
      retune(session);
    });
  switch (text.toLowerCase()) {
    case '':
    case 'show':
      return goal ? `${STATES[goal.state]} (${goal.turns} ${goal.turns === 1 ? 'turn' : 'turns'}): ${goal.text}` : NONE;
    case 'clear':
    case 'stop':
    case 'off':
    case 'reset':
    case 'none':
    case 'cancel':
      if (!goal) return NONE;
      change(undefined);
      return `Goal cleared: ${goal.text}`;
    case 'pause':
      if (goal?.state !== 'active') return "There's no active goal to pause.";
      change({ ...goal, state: 'paused' });
      return 'Goal paused: the agent stops after this turn. Type "/goal resume" to continue.';
    case 'resume':
      if (!goal) return NONE;
      if (goal.state === 'active') return `Already working on this goal: ${goal.text}`;
      return workTowards(place, { ...goal, state: 'active', turns: 0 });
    case 'edit':
      return goal ? `To change the goal, type "/goal" and the new one. It is now: ${goal.text}` : NONE;
  }
  return workTowards(place, { text, state: 'active', turns: 0 });
}

/** Has it work towards a goal, at once or after the turn that is under way, and says what it may do for that */
function workTowards({ thread, session }: CommandPlace, goal: AgentGoal): string | void {
  if (goal.text.length > LONGEST) {
    throw new Error(`A goal can have up to ${LONGEST} characters, and this one has ${goal.text.length}`);
  }
  const allowed = allowedFor(sessionById(session)!);
  const last = latestTurnOf(thread);
  // One that is being stopped is not gone on from
  if (last && last.endedAt === undefined && last.state !== 'stopped') {
    // Another agent's
    if (last.session !== session) assertFree(thread);
    transact(() => {
      changeSession(session, { goal: { ...goal, first: goal.first ?? last.id } });
      retune(session);
    });
    return [`After this turn, the agent starts on this goal: ${goal.text}`, allowed].filter(Boolean).join('\n\n');
  }
  transact(() => {
    takeGoalTurn({ thread, session }, goal);
    takeNext(thread);
  });
  return allowed;
}

/** How a session's agent works towards a goal, in a sentence, where that isn't as the session is set to */
function allowedFor(session: AgentSession): string | undefined {
  const provider = providerOf(session.provider);
  const needed = modeCalled(provider, provider.towardsGoal);
  if (needed) return `While it works on this goal, ${provider.name} ${needed.means}.`;
  if (!modeOfItsOwn(session)?.plans) return undefined;
  const mode = modeAfterPlanning(session);
  return `While it works on this goal, ${provider.name} doesn't plan first. It ${mode ? mode.means : 'works as it was set before it planned'}.`;
}
