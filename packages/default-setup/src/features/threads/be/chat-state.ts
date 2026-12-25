// What goes on in a thread. It is what the thread's agent did last, and nothing of it is kept apart from that.
import { statesOfTurns } from '#features/agents/be/repository.ts';
import type { Turn } from '#features/agents/entities.ts';
import type { ChatState, ThreadEntity } from './types.ts';

type Visited = Pick<ThreadEntity, 'id' | 'timestamp' | 'lastVisitedTimestamp'>;

const STATES: Record<Turn['state'], ChatState> = {
  queued: 'working',
  running: 'working',
  waiting: 'paused',
  failed: 'error',
  stopped: 'idle',
  done: 'success',
};

/** The threads, each with what goes on in it */
export function withChatState<T extends Visited & Pick<ThreadEntity, 'turn'>>(threads: readonly T[]): Array<T & { chatState: ChatState }> {
  const turns = statesOfTurns(threads.flatMap(({ turn }) => turn ?? []));
  return threads.map((thread) => ({ ...thread, chatState: chatStateOf(thread.turn && turns.get(thread.turn), thread) }));
}

/** What the last turn of a thread's agent says. One that went well is news until its thread is looked at */
export function chatStateOf(turn: Pick<Turn, 'state' | 'endedAt'> | undefined, thread: Visited): ChatState {
  if (!turn) return 'idle';
  const isSeen = turn.state === 'done' && turn.endedAt! <= (thread.lastVisitedTimestamp ?? thread.timestamp);
  return isSeen ? 'idle' : STATES[turn.state];
}
