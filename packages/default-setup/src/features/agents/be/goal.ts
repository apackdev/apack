// A goal: what an agent works towards turn after turn, without the user, until it says it is there. Stopping a turn, or
// one that fails, leaves the goal as it is, and the next turn that is done goes on with it.
import { query } from '#generated/ears.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import { addTurn, changeSession, queuedTurnsOf, sessionById } from './repository.ts';
import type { AgentGoal } from './types.ts';
import type { Turn } from '../entities.ts';

/** Past which it is not getting there, whatever it says */
export const MAX_GOAL_TURNS = 50;

/** What the agent says once it is there */
const WORD = 'GOAL_MET';
const REACHED = new RegExp(`\\b${WORD}\\b`);

/** What an agent is told of its goal, at first and with each turn after */
export function goalPrompt({ text, turns }: Pick<AgentGoal, 'text' | 'turns'>): string {
  return [
    turns > 1 ? 'Go on working towards your goal. It is the user who set it:' : 'The user set you a goal to work towards:',
    `<goal>\n${text}\n</goal>`,
    'Act on it without asking for confirmation, and keep to all of it: do not make it smaller to be done sooner. '
      + 'Look at how things stand now rather than at what was said of them before.',
    `Once every part of it is done and you have checked that it is, say ${WORD}. Until then do not say that word: `
      + 'end your turn when you have made progress, and you will be told to go on.',
  ].join('\n\n');
}

/** Has the agent go on once a turn is done, unless it is there, it has had its turns or the user said something since */
export function goOnWithGoal({ session: sessionId, thread, reply }: Turn): void {
  const goal = sessionById(sessionId)?.goal;
  if (goal?.state !== 'active') return;
  const said = reply && query.ids(reply).ofType('Message').pickOne(['text'])?.text;
  // Before its first turn it was never told of this goal, and speaks of the one it had
  if (goal.turns > 0 && said && REACHED.test(said)) {
    changeSession(sessionId, { goal: { ...goal, state: 'reached' } });
    chat.sendSystemMessage({ threadId: thread, text: `Goal reached: ${goal.text}` });
    return;
  }
  if (goal.turns >= MAX_GOAL_TURNS) {
    changeSession(sessionId, { goal: { ...goal, state: 'ended' } });
    chat.sendSystemMessage({
      threadId: thread,
      text: `Stopped after ${goal.turns} turns towards the goal: ${goal.text}\nSay "/goal resume" to go on.`,
    });
    return;
  }
  if (queuedTurnsOf(thread).length === 0) takeGoalTurn({ session: sessionId, thread }, goal);
}

/** Adds the next turn towards a goal, which is taken as soon as the thread has none */
export function takeGoalTurn({ session, thread }: Pick<Turn, 'session' | 'thread'>, { text, turns, first }: AgentGoal): void {
  const turn = addTurn({ thread, session, state: 'queued', requests: [], text: goalPrompt({ text, turns: turns + 1 }) });
  changeSession(session, { goal: { text, state: 'active', turns: turns + 1, first: first ?? turn } });
}
