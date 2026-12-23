// A thread that goes on from a point of another. It holds what was said there up to a message, and each agent that was in
// on that has a session of its own there, which remembers as much.
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, write, type EARS } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { repository } from '#generated/repository.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import { cutSession, cutThread, goOnWithLeft } from './cut.ts';
import { providerOf } from './providers/index.ts';
import { completeMessages } from './reply.ts';
import { addSession, addTurn, changeTurn, sessionsOf } from './repository.ts';
import { inputOf } from './session-settings.ts';
import { holdThread } from './turn.ts';
import type { AgentSession, SessionCut } from './types.ts';

export interface ForkArgs {
  threadId: EARS.EntityId;
  /** The last message the new thread holds */
  messageId: EARS.EntityId;
}

/** Starts a thread that goes on from a message of another, which stays as it is */
export function fork({ threadId, messageId }: ForkArgs, { refuse }: CommandScope<'gone'>): { threadId: EARS.EntityId } {
  return transact(() => {
    const cut = cutThread(threadId, messageId, 'after');
    if (!cut) throw refuse('gone', 'That message is not in the thread any more');
    const thread = startThreadLike(threadId);

    const copies = sessionsOf(threadId).map((session) => {
      const { provider, cwd, worktreeOf, addDirs, settings, model } = session;
      const id = addSession({ thread, provider, cwd, worktreeOf, addDirs, settings, model });
      return { id, of: session, cut: cutSession(session, cut) };
    });
    const sessions = new Map(copies.map(({ of, id }) => [of.id, id]));
    const turns = new Map(
      cut.kept.map(({ id, session, ref, state, plan, compacts, usage, cost, error, startedAt, endedAt }) => [
        id,
        addTurn({
          thread,
          session: sessions.get(session)!,
          ref,
          state,
          plan,
          compacts,
          usage,
          cost,
          error,
          startedAt,
          endedAt,
          requests: [],
        }),
      ]),
    );
    const messages = repository.chatCommands.copyMessagesUpTo({
      sourceThreadId: threadId,
      targetThreadId: thread,
      upToMessageId: messageId,
      turns,
    });
    const copyOf = (message: EARS.EntityId | undefined) => message && messages.get(message);
    for (const { id, message, reply, compactsFrom } of cut.kept) {
      changeTurn(turns.get(id)!, { message: copyOf(message), reply: copyOf(reply), compactsFrom: copyOf(compactsFrom) });
    }
    const last = cut.kept.at(-1);
    if (last) write(thread).set('turn', turns.get(last.id)!);
    // Some of it may have been under way there, and nothing goes on with the copy
    completeMessages(repository.threadQueries.messages(thread), 'stopped');

    holdThread(thread, (held) => ({
      stop() {},
      async run() {
        for (const copy of copies) await copySession(thread, copy, held);
      },
    }));
    afterCommit(() =>
      tell('brain', {
        type: 'TRIGGER_BRAIN_EVENT',
        eventType: 'thread.fork',
        payload: { sourceThreadId: threadId, sourceMessageId: messageId, newThreadId: thread },
      }),
    );
    return { threadId: thread };
  });
}

/** Starts a thread as another is, but for what was said in it */
function startThreadLike(source: EARS.EntityId): EARS.EntityId {
  const { threadCommands, threadQueries } = repository;
  const { topic, instructions, agent, plan } = threadQueries.byId(source)!;
  const { id } = threadCommands.create({
    topic: `Fork ${threadCommands.forkCount(source) + 1} - ${topic || 'Untitled'}`,
    instructions: instructions ?? '',
  });
  threadCommands.linkFork(source, id);
  threadCommands.markAsVisited(id);
  write(id).setMany({ agent, plan });
  return id;
}

/** Has an agent copy its session of the other thread. Where it can't, it starts one here, and is told what was said */
async function copySession(
  thread: EARS.EntityId,
  { id, of, cut }: { id: EARS.EntityId; of: AgentSession; cut: SessionCut },
  held: () => boolean,
): Promise<void> {
  // It was in on nothing of what the thread holds
  if (of.ref === undefined || cut.kept.length === 0) return;
  const provider = providerOf(of.provider);
  try {
    const left = await provider.fork({ ...inputOf(of), ref: of.ref }, cut);
    // Taken back meanwhile, the thread holds less than the copy does
    if (held()) transact(() => goOnWithLeft(id, cut, left));
  } catch (error) {
    if (!held()) return;
    const text = `⚠️ ${provider.name} could not copy its session, so it starts a new one here and is told what was said. ${errorMessage(error)}`;
    chat.sendSystemMessage({ threadId: thread, text });
  }
}
