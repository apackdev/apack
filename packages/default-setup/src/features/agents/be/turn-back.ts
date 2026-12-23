// Taking a thread back to an earlier message: that message goes and all after it, and so does what the agents remember
// of them, which each forgets as it takes its next turn (`cut.ts`). The files can go back too, and what is left can be
// summed up.
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, write, type EARS } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { repository } from '#generated/repository.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import { cutSession, cutThread } from './cut.ts';
import { providerOf } from './providers/index.ts';
import { addTurn, changeSession, removeTurns, sessionsOf } from './repository.ts';
import { inputOf } from './session-settings.ts';
import { endTurn, holdThread, settleTurn } from './turn.ts';
import type { AgentSession, Turn } from './types.ts';

export interface TurnBackArgs {
  threadId: EARS.EntityId;
  /** The first message that goes */
  messageId: EARS.EntityId;
}

/** Takes a thread back to before a message, and with `restoreFiles` the files its agents changed since */
export function revert({ restoreFiles = false, ...args }: TurnBackArgs & { restoreFiles?: boolean }, scope: CommandScope<'gone'>): void {
  transact(() => void takeBack(args, restoreFiles ? 'rewind' : 'revert', scope));
}

/** Takes a thread back to before a message, and has the agent that answered last by then sum up what is left */
export function summarize(args: TurnBackArgs, scope: CommandScope<'gone'>): void {
  transact(() => {
    const last = takeBack(args, 'summarize', scope).findLast(({ ref }) => ref !== undefined);
    if (last) addTurn({ thread: args.threadId, session: last.session, state: 'queued', requests: [], compacts: true });
    else chat.sendSystemMessage({ threadId: args.threadId, text: '⚠️ There is nothing to summarize: no agent has answered before this.' });
  });
}

/** Answers the turns that are left */
function takeBack(
  { threadId, messageId }: TurnBackArgs,
  kind: 'revert' | 'rewind' | 'summarize',
  { refuse }: CommandScope<'gone'>,
): Turn[] {
  const cut = cutThread(threadId, messageId, 'before');
  if (!cut) throw refuse('gone', 'That message is not in the thread any more');
  const over = endTurn(threadId);
  const { deletedIds } = repository.chatCommands.softDeleteMessagesAfter({ threadId, messageId });
  // A command said while the turn ran stands between its messages, so there may be some of it that stay
  for (const turn of cut.dropped) if (turn.endedAt === undefined) settleTurn(turn, { outcome: 'stopped' });

  const gone = new Set(cut.dropped.map(({ id }) => id));
  const rewinds: Array<{ session: AgentSession; turnRef: string }> = [];
  for (const session of sessionsOf(threadId)) {
    const { id, ref, goal } = session;
    const left = cutSession(session, cut);
    const [first] = left.dropped;
    if (ref !== undefined && first !== undefined) {
      changeSession(id, { cut: left });
      if (kind === 'rewind') rewinds.push({ session, turnRef: first });
    }
    if (goal?.first && gone.has(goal.first)) changeSession(id, { goal: undefined });
  }
  removeTurns([...gone]);
  const last = cut.kept.at(-1);
  if (last) write(threadId).set('turn', last.id);
  else write(threadId).delete('turn');

  // Held until nothing runs any more of the turn that was under way: the next one would run into it
  holdThread(threadId, () => ({
    stop() {},
    async run() {
      await over;
      for (const { session, turnRef } of rewinds) await putFilesBack(session, turnRef);
    },
  }));
  afterCommit(() =>
    tell('brain', {
      type: 'TRIGGER_BRAIN_EVENT',
      eventType: 'thread.revert',
      payload: { threadId, messageId, kind, deletedMessageIds: deletedIds },
    }),
  );
  return cut.kept;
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
