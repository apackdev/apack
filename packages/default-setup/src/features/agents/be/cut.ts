// Where a thread is cut, when it is taken back or another one goes on from the middle of it: which of its turns stay, and
// what that leaves each agent of its session.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { messagesIn } from '#features/threads/be/repository/messages.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import type { AgentProvider, SessionLeft } from './provider.ts';
import { changeSession, changeTurn, sessionById, sessionsOf, turnsOf } from './repository.ts';
import { inputOf } from './session-input.ts';
import type { SessionCut } from './types.ts';
import type { AgentSession, Turn } from '../entities.ts';

/** A thread's turns, each oldest first: those that stay, and from the first that does not stay whole on those that go */
export interface ThreadCut {
  kept: Turn[];
  dropped: Turn[];
}

/** Cuts a thread at one of its messages, which goes too where it is cut `before` it. Nothing where it has no such message */
export function cutThread(thread: IdOf, messageId: IdOf, side: 'before' | 'after'): ThreadCut | undefined {
  const messages = messagesIn(thread, ['turn']);
  const at = messages.findIndex(({ id }) => id === messageId);
  if (at < 0) return undefined;
  const gone = new Set(messages.slice(side === 'before' ? at : at + 1).map(({ turn }) => turn));
  const turns = turnsOf(thread);
  const first = turns.findIndex((turn) => gone.has(turn.id) || turn.endedAt === undefined);
  return first < 0 ? { kept: turns, dropped: [] } : { kept: turns.slice(0, first), dropped: turns.slice(first) };
}

/** What a cut leaves of a session. What its agent was still to forget from before, it still is */
export function cutSession({ id, cut }: AgentSession, { kept, dropped }: ThreadCut): SessionCut {
  // A turn that never got to the agent has no name of the agent's
  const namesOf = (turns: Turn[]) => turns.flatMap(({ session, ref }) => (session === id && ref !== undefined ? [ref] : []));
  return { kept: namesOf(kept), dropped: [...namesOf(dropped), ...(cut?.dropped ?? [])] };
}

/** Has the agents forget the turns a cut drops (`forgetDropped`). Answers the sessions that have any of them */
export function dropTurns(thread: IdOf, cut: ThreadCut): AgentSession[] {
  return sessionsOf(thread).flatMap((session) => {
    // One that was started may be in the session, though the agent never said what it calls it
    const isIn = (turn: Turn) => turn.session === session.id && (turn.ref !== undefined || turn.startedAt !== undefined);
    if (session.ref === undefined || !cut.dropped.some(isIn)) return [];
    changeSession(session.id, { cut: cutSession(session, cut) });
    return [session];
  });
}

/** Has an agent forget a turn that is no part of its thread, by what it calls it, which may change while it takes the turn */
export function dropTurn(id: IdOf, ref: string): void {
  const session = sessionById(id);
  if (!session) return;
  const { kept, dropped } = cutSession(session, { kept: turnsOf(session.thread), dropped: [] });
  changeSession(id, { cut: { kept, dropped: [ref, ...dropped] } });
}

/** A session that its agent can't forget in what it is to, so that it starts again, and is told what is left */
export interface LostSession {
  /** What kept it from that, where it says */
  why?: string;
  /** Gives it up, once there is one in its place. The agent may be unable to start that either, and has this one until then */
  giveUp(): void;
}

/**
 * Has an agent forget what was dropped from its session, which is done as it takes its next turn: by then the thread may
 * have been taken back further. Answers the session where it can't. `held` says whether the turn still has the thread: where it
 * doesn't, this is for the next one to do.
 */
export async function forgetDropped(id: IdOf, provider: AgentProvider, held: () => boolean): Promise<LostSession | undefined> {
  const session = sessionById(id);
  if (!session?.cut) return undefined;
  const { thread, ref, cut } = session;
  let left: SessionLeft | undefined;
  let why: string | undefined;
  try {
    left = ref === undefined ? undefined : await provider.fork({ ...(await inputOf(session)), ref }, cut);
  } catch (error) {
    why = errorMessage(error);
  }
  if (!held()) return undefined;
  const goOn = () => {
    const now = sessionById(id)?.cut;
    if (!now) return;
    // Taken back further while the agent was at it
    const dropped = now.dropped.filter((turn) => !cut.dropped.includes(turn));
    // How full it is now, it has yet to say
    changeSession(id, { cut: dropped.length > 0 ? { ...now, dropped } : undefined, window: undefined });
    goOnWithLeft(id, cut, left);
  };
  // With nothing of its own to keep, it loses nothing by starting again
  if (left || ref === undefined || (why === undefined && cut.kept.length === 0)) {
    transact(goOn);
    return undefined;
  }
  return {
    why,
    giveUp() {
      const text = `⚠️ Couldn't take ${provider.name}'s session back, so it starts a new one and is given the messages left here.`;
      chat.sendSystemMessage({ threadId: thread, text: why === undefined ? text : `${text} ${why}` });
      goOn();
    },
  };
}

/** Has a session go on with what its agent left of it. The turns it was to keep and does not have, it is told again */
export function goOnWithLeft(id: IdOf, { kept }: SessionCut, left: SessionLeft | undefined): void {
  const session = sessionById(id);
  if (!session) return;
  changeSession(id, { ref: left?.ref });
  const lost = new Set(kept.filter((ref) => !left?.kept.includes(ref)));
  for (const turn of turnsOf(session.thread)) {
    if (turn.session === id && turn.ref !== undefined && lost.has(turn.ref)) changeTurn(turn.id, { ref: undefined });
  }
}
