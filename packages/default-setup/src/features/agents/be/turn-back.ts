// Taking a thread back to an earlier message: that message goes and all after it, and so does what the agents remember
// of them, which each forgets as it takes its next turn (`cut.ts`). The files can go back too. Or nothing is taken back,
// and an agent sums up what was said from the message on, which is then hidden under what it made of it (`summary.ts`).
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { tell } from '#generated/events.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import { stop } from './agents.ts';
import { cutThread, dropTurns } from './cut.ts';
import { providerOf } from './providers/index.ts';
import { addTurn, changeSession, removeTurns, sessionsOf } from './repository.ts';
import { inputOf } from './session-settings.ts';
import { summaryPrompt } from './summary.ts';
import { endTurn, holdThread, isHeld, settleTurn, startTurn } from './turn.ts';
import type { AgentSession } from '../entities.ts';

export interface TurnBackArgs {
  threadId: IdOf;
  /** The first message of what goes, or is summed up */
  messageId: IdOf;
}

type Refuse = CommandScope<'gone'>['refuse'];

/** Takes a thread back to before a message, and with `restoreFiles` the files its agents changed since */
export function revert(
  { threadId, messageId, restoreFiles = false }: TurnBackArgs & { restoreFiles?: boolean },
  { refuse }: CommandScope<'gone'>,
): void {
  const cut = cutAt({ threadId, messageId }, refuse);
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
    if (last) write(threadId).set('turn', last.id);
    else write(threadId).delete('turn');

    // Held until nothing runs any more of the turn that was under way: the next one would run into it
    holdThread(threadId, () => ({
      stop() {},
      async run() {
        await over;
        if (!restoreFiles) return;
        for (const { session, left } of shortened) if (left.dropped.length > 0) await putFilesBack(session, left.dropped[0]);
      },
    }));
    tellFlows({ threadId, messageId }, restoreFiles ? 'rewind' : 'revert', deletedIds);
  });
}

/** Has the agent that answered last sum up what was said from a message on. What was said before that stays as it is */
export function summarize(args: TurnBackArgs, { refuse }: CommandScope<'gone' | 'nothing'>): void {
  const { threadId, messageId } = args;
  const last = cutAt(args, refuse).dropped.findLast(({ ref }) => ref !== undefined);
  if (!last) throw refuse('nothing', 'There is nothing to sum up: no agent has answered since that message');
  const { text } = query.ids(messageId).ofType('Message').pickOne(['text'])!;
  transact(() => {
    stop({ threadId });
    const turn = addTurn({
      thread: threadId,
      session: last.session,
      state: 'queued',
      requests: [],
      compacts: true,
      compactsFrom: messageId,
      text: summaryPrompt(text),
    });
    if (!isHeld(threadId)) startTurn(turn);
    tellFlows(args, 'summarize', []);
  });
}

function cutAt({ threadId, messageId }: TurnBackArgs, refuse: Refuse) {
  const cut = cutThread(threadId, messageId, 'before');
  if (!cut) throw refuse('gone', 'That message is not in the thread any more');
  return cut;
}

function tellFlows({ threadId, messageId }: TurnBackArgs, kind: 'revert' | 'rewind' | 'summarize', deletedMessageIds: string[]): void {
  const payload = { threadId, messageId, kind, deletedMessageIds };
  afterCommit(() => tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.revert', payload }));
}

/** Has an agent put the files back as they were before one of its turns */
async function putFilesBack(session: AgentSession, turnRef: string): Promise<void> {
  const provider = providerOf(session.provider);
  try {
    if (!provider.rewindFiles) throw new Error(`${provider.name} keeps no copies of them.`);
    await provider.rewindFiles({ ...inputOf(session), ref: session.ref! }, turnRef);
    tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
  } catch (error) {
    chat.sendSystemMessage({ threadId: session.thread, text: `⚠️ The files could not be put back. ${errorMessage(error)}` });
  }
}
