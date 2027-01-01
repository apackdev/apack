// Taking a thread back to an earlier message: that message goes and all after it, and so does what the agents remember
// of them, which each forgets as it takes its next turn (`cut.ts`). The files can go back too. Or nothing is taken back,
// and an agent sums up what was said from the message on, which is then hidden under what it made of it (`summary.ts`).
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { emitFlowEvent, tell } from '#generated/events.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import type { Refusing } from './agents.ts';
import { stop } from './messages.ts';
import { cutThread, dropTurns } from './cut.ts';
import { providerOf } from './providers/index.ts';
import { addTurn, changeSession, removeTurns, sessionsOf } from './repository.ts';
import { inputOf } from './session-input.ts';
import { summaryPrompt } from './summary.ts';
import { endTurn, holdThread, settleTurn, takeNext } from './turn.ts';
import type { AgentSession } from '../entities.ts';

export interface TurnBackArgs {
  threadId: IdOf;
  /** The first message of what goes, or is summed up */
  messageId: IdOf;
}

/** Takes a thread back to before a message, and with `restoreFiles` the files its agents changed since */
export function revert(
  { threadId, messageId, restoreFiles = false }: TurnBackArgs & { restoreFiles?: boolean },
  scope: Refusing<'gone'>,
): void {
  const cut = cutAt({ threadId, messageId }, scope);
  transact(() => {
    const over = endTurn(threadId);
    const { deletedIds } = chatCommands.softDeleteMessagesAfter({ threadId, messageId });
    // A command said while the turn ran stands between its messages, so there may be some of it that stay
    for (const turn of cut.dropped) if (turn.endedAt === undefined) settleTurn(turn, { outcome: 'stopped' });

    const shortened = dropTurns(threadId, cut);
    const gone = new Set(cut.dropped.map(({ id }) => id));
    for (const { id, goal } of sessionsOf(threadId)) if (goal?.first && gone.has(goal.first)) changeSession(id, { goal: undefined });
    removeTurns([...gone]);
    const last = cut.kept.at(-1);
    update(threadId, { turn: last?.id ?? null });

    // Held until nothing runs any more of the turn that was under way: the next one would run into it
    holdThread(threadId, () => ({
      stop() {},
      async run() {
        await over;
        if (!restoreFiles) return;
        for (const session of shortened) {
          // Of this one's alone: in those of an earlier revert the user has left the files as they were. A compaction changed none
          const first = cut.dropped.find(({ session: of, ref, compacts }) => of === session.id && ref !== undefined && !compacts);
          if (first) await putFilesBack(session, first.ref!);
        }
      },
    }));
    emitFlowEvent('thread.revert', { threadId, messageId, kind: restoreFiles ? 'rewind' : 'revert', deletedMessageIds: deletedIds });
  });
}

/** Has the agent that answered last sum up what was said from a message on. What was said before that stays as it is */
export function summarize({ threadId, messageId }: TurnBackArgs, scope: Refusing<'gone' | 'nothing'>): void {
  const last = cutAt({ threadId, messageId }, scope).dropped.findLast(({ ref, compacts }) => ref !== undefined && !compacts);
  if (!last) throw scope.refuse('nothing', 'Nothing to summarize: no agent has replied since that message');
  const { text } = query.ids(messageId).ofType('Message').first(['text'])!;
  transact(() => {
    stop({ threadId });
    addTurn({
      thread: threadId,
      session: last.session,
      state: 'queued',
      requests: [],
      compacts: true,
      compactsFrom: messageId,
      text: summaryPrompt(text),
    });
    takeNext(threadId);
    emitFlowEvent('thread.revert', { threadId, messageId, kind: 'summarize', deletedMessageIds: [] });
  });
}

function cutAt({ threadId, messageId }: TurnBackArgs, { refuse }: Refusing<'gone'>) {
  const cut = cutThread(threadId, messageId, 'before');
  if (!cut) throw refuse('gone', 'This message is no longer in the thread');
  return cut;
}

/** Has an agent put the files back as they were before one of its turns */
async function putFilesBack(session: AgentSession, turnRef: string): Promise<void> {
  const provider = providerOf(session.provider);
  try {
    if (!provider.rewindFiles) throw new Error(`${provider.name} doesn't keep copies of them.`);
    await provider.rewindFiles({ ...(await inputOf(session)), ref: session.ref! }, turnRef);
    tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
  } catch (error) {
    chat.sendSystemMessage({ threadId: session.thread, text: `⚠️ Couldn't restore the files. ${errorMessage(error)}` });
  }
}
