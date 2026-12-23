// `/goal`: gives a thread's agent a goal, and says, changes, holds or takes back the one it has.
import { transact } from '#generated/ears.ts';
import { takeGoalTurn } from './goal.ts';
import { changeSession, sessionById } from './repository.ts';
import type { CommandPlace } from './slash-commands.ts';
import { assertFree, takeNext } from './turn.ts';
import type { AgentGoal } from './types.ts';

/** How long one may be, in characters: it is told with every turn */
const LONGEST = 4000;

const STATES = {
  active: 'It works towards this goal',
  paused: 'This goal is paused',
  reached: 'It reached this goal',
  ended: 'It had its turns and did not reach this goal',
} as const satisfies Record<AgentGoal['state'], string>;

const NONE = 'It has no goal.';

/** A word is one of the command's own only where nothing else is said */
export function sayGoal(text: string, place: CommandPlace): string | void {
  const { session } = place;
  const goal = sessionById(session)!.goal;
  const change = (to: AgentGoal | undefined) => transact(() => changeSession(session, { goal: to }));
  switch (text.toLowerCase()) {
    case '':
    case 'show':
      return goal ? `${STATES[goal.state]} (${goal.turns} ${goal.turns === 1 ? 'turn' : 'turns'} so far): ${goal.text}` : NONE;
    case 'clear':
    case 'stop':
    case 'off':
    case 'none':
    case 'cancel':
      if (!goal) return NONE;
      change(undefined);
      return `It works towards this no more: ${goal.text}`;
    case 'pause':
      if (goal?.state !== 'active') return 'It works towards no goal.';
      change({ ...goal, state: 'paused' });
      return 'It stops after this turn. Say "/goal resume" to have it go on.';
    case 'resume':
      if (!goal) return NONE;
      if (goal.state === 'active') return `${STATES.active} already: ${goal.text}`;
      return workTowards(place, { ...goal, turns: 0 });
  }

  const [, edited] = /^edit\s+([^]+)$/i.exec(text) ?? [];
  // With no goal to change, it is a goal that begins with that word
  if (edited && goal) {
    refuseLonger(edited);
    change({ ...goal, text: edited });
    return `Its goal is now: ${edited}`;
  }
  if (goal?.state === 'active') throw new Error(`${STATES.active} already: ${goal.text}. Say "/goal clear" first`);
  return workTowards(place, { text: text.replace(/^set\s+/i, ''), state: 'active', turns: 0 });
}

function workTowards({ thread, session }: CommandPlace, goal: AgentGoal): void {
  refuseLonger(goal.text);
  assertFree(thread);
  transact(() => {
    takeGoalTurn({ thread, session }, goal);
    takeNext(thread);
  });
}

function refuseLonger(goal: string): void {
  if (goal.length > LONGEST) throw new Error(`A goal has at most ${LONGEST} characters, and this one has ${goal.length}`);
}
