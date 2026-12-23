// Where a thread is cut, when it is taken back or another one goes on from the middle of it: which of its turns stay, and
// what that leaves each agent of its session.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { EARS, query, transact } from '#generated/ears.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import type { AgentProvider } from './provider.ts';
import { changeSession, sessionById, turnsOf } from './repository.ts';
import { inputOf } from './session-settings.ts';
import type { AgentSession, SessionCut, Turn } from './types.ts';

/** A thread's turns, each oldest first: those that stay, and from the first that does not stay whole on those that go */
export interface ThreadCut {
  kept: Turn[];
  dropped: Turn[];
}

/** Cuts a thread at one of its messages, which goes too where it is cut `before` it. Nothing where it has no such message */
export function cutThread(thread: EARS.EntityId, messageId: EARS.EntityId, side: 'before' | 'after'): ThreadCut | undefined {
  const messages = query
    .ids(thread)
    .out(EARS.RelKind.CONTAINS, EARS.Entity.Message)
    .pick(['turn'] as const);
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

/**
 * Has an agent forget what its thread was taken back past, which is done as it takes its next turn: by then the thread
 * may have been taken back further. Where it can't, it starts again, and is told what is left.
 */
export async function forgetDropped(id: EARS.EntityId, provider: AgentProvider): Promise<void> {
  const session = sessionById(id);
  if (!session?.cut) return;
  const { thread, ref, cut } = session;
  let left: string | undefined;
  try {
    left = ref && (await provider.rollBack({ ...inputOf(session), ref }, cut));
  } catch (error) {
    const text = `⚠️ ${provider.name} could not take its session back, so it starts a new one and is told what is left here. ${errorMessage(error)}`;
    chat.sendSystemMessage({ threadId: thread, text });
  }
  transact(() => {
    const now = sessionById(id)?.cut;
    if (!now) return;
    // Taken back further while the agent was at it
    const dropped = now.dropped.filter((turn) => !cut.dropped.includes(turn));
    changeSession(id, { ref: left, cut: dropped.length > 0 ? { ...now, dropped } : undefined });
  });
}
