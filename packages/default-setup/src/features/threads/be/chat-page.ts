// A thread as its chat shows it: what it says of itself, what its agent does, and which of its messages the page has.
// Each of those is a view of its own, so that a reply streaming into one reads that one again and nothing else.
import { findSession, turnById } from '#features/agents/be/repository.ts';
import { placeOfWork } from '#features/agents/be/session-place.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatQueries } from './repository/index.ts';
import { chatStateOf } from './chat-state.ts';
import type { ChatPage, ShownMessage } from './types.ts';

const FIELDS = ['shortCode', 'topic', 'instructions', 'status', 'timestamp', 'pinned', 'agent', 'turn', 'lastVisitedTimestamp'] as const;

/** The thread with its last `limit` messages and the queued ones, or `null` once it is gone */
export function chatPage(threadId: IdOf, limit: number): ChatPage | null {
  const thread = query.ids(threadId).ofType('Thread').first(FIELDS);
  if (!thread) return null;
  const { lastVisitedTimestamp: _visited, turn: latest, ...shown } = thread;
  const turn = latest && turnById(latest);
  // One that talks to no agent yet works nowhere
  const place = thread.agent ? placeOfWork(threadId, findSession(threadId, thread.agent)) : undefined;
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
    cwd: place?.cwd,
    // Where there is a turn, that asks for one
    ...(place && !place.cwd && (place.asksFolder || turn) && { asksFolder: true }),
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
