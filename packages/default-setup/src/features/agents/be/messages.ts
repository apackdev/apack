// What is said to an agent in a thread, and taken back again. The turn that comes of it is the runner's (`turn.ts`).
import type { IdOf } from '@apackdev/sdk/define';
import { query, transact } from '#generated/ears.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import type { SendArgs, Refusing } from './agents.ts';
import { addTurn, changeTurn, latestTurnOf, queuedTurnsOf, turnById } from './repository.ts';
import { cancelQueued, isHeld, startTurn, stopTurn } from './turn.ts';

type Said = Pick<SendArgs, 'text' | 'references'> & Record<'plan' | 'composed', boolean>;

/** Adds a message and the turn that answers it. A turn under way is finished first; one that waits for the user gives way */
export function say(thread: IdOf, session: IdOf, { text, references, plan, composed }: Said): IdOf {
  // One message waits at most: a later one takes its place
  cancelQueued(queuedTurnsOf(thread).filter(({ message }) => message));
  const waits = isHeld(thread);
  const turn = addTurn({ thread, session, state: 'queued', requests: [], ...(plan && { plan }), ...(composed && { composed }) });
  const { id: messageId } = chatCommands.addMessage({
    threadId: thread,
    text,
    sender: 'user',
    references,
    turn,
    ...(waits && { status: 'queued' }),
  });
  changeTurn(turn, { message: messageId });

  if (latestTurnOf(thread)?.state === 'waiting') stopTurn(thread);
  if (!waits) startTurn(turn);
  return messageId;
}

/** Stops what a thread's agent does, and takes back what waits for it */
export function stop({ threadId }: { threadId: IdOf }): void {
  transact(() => {
    cancelQueued(queuedTurnsOf(threadId));
    stopTurn(threadId);
  });
}

/** Takes back a message that waits. One whose turn has begun stays: its agent was told of it */
export function unqueue({ messageId }: { messageId: IdOf }, { refuse }: Refusing<'under-way'>): void {
  const id = query.ids(messageId).ofType('Message').first(['turn'])?.turn;
  const turn = id && turnById(id);
  if (!turn) return;
  if (turn.state !== 'queued') throw refuse('under-way', 'The agent has already started on this message. Stop it instead.');
  cancelQueued([turn]);
}
