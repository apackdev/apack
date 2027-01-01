// A thread as its chat shows it: what it says of itself, what its agent does, and which of its messages the page has.
// Each of those is a view of its own, so that a reply streaming into one reads that one again and nothing else.
import { findSession, sessionById, turnById } from '#features/agents/be/repository.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatQueries } from './repository/index.ts';
import { chatStateOf } from './chat-state.ts';
import type { ChatPage, ShownMessage } from './types.ts';

const FIELDS = [
  'shortCode',
  'topic',
  'instructions',
  'status',
  'timestamp',
  'pinned',
  'agent',
  'plan',
  'turn',
  'lastVisitedTimestamp',
] as const;

/** The thread with its last `limit` messages and the queued ones, or `null` once it is gone */
export function chatPage(threadId: IdOf, limit: number): ChatPage | null {
  const thread = query.ids(threadId).ofType('Thread').first(FIELDS);
  if (!thread) return null;
  const { lastVisitedTimestamp: _visited, turn: latest, ...shown } = thread;
  const turn = latest && turnById(latest);
  // An agent that takes its first turn in a thread works where the one before it did
  const session = (thread.agent && findSession(threadId, thread.agent)) || (turn && sessionById(turn.session));
  return {
    ...shown,
    chatState: chatStateOf(turn, thread),
    ...(turn && {
      turn: {
        id: turn.id,
        state: turn.state,
        reply: turn.reply,
        compacts: turn.compacts,
        compactsFrom: turn.compactsFrom,
        delay: turn.delay,
      },
    }),
    cwd: session?.cwd,
    // Where there is a turn, that asks for one
    ...(session && !session.cwd && (session.asksFolder || turn) && { asksFolder: true }),
    ...chatQueries.messagePage(threadId, limit),
  };
}

/**
 * A message, or `null` once it is gone. The last one of a turn says what the turn took, once that is over, and a summary
 * whether what it sums up is shown
 */
export function shownMessage(id: IdOf): ShownMessage | null {
  const message = chatQueries.messageById(id);
  if (message?.sender === 'marker') {
    const summed = query.ids(id).out('compacts', 'Message').all(['compacted']);
    return { ...message, isOpen: summed.some(({ compacted }) => !compacted) };
  }
  const turn = message?.sender === 'assistant' && message.turn ? turnById(message.turn) : undefined;
  if (!message || turn?.reply !== id || turn.endedAt === undefined) return message;
  const { usage, cost, startedAt, endedAt } = turn;
  return { ...message, took: { usage, cost, startedAt, endedAt } };
}
