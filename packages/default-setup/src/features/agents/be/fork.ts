// A thread that goes on from a point of another. It holds what was said there up to a message, and each agent that was in
// on that has a session of its own there, which remembers as much.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact, update } from '#generated/ears.ts';
import { emitFlowEvent } from '#generated/events.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands, threadQueries, threadCommands } from '#features/threads/be/repository/index.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import type { Refusing } from './agents.ts';
import { cutSession, cutThread, goOnWithLeft } from './cut.ts';
import type { SessionLeft } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { completeMessages } from './reply.ts';
import { addSession, addTurn, changeTurn, sessionsOf } from './repository.ts';
import { inputOf } from './session-input.ts';
import { holdThread } from './turn.ts';
import type { SessionCut } from './types.ts';
import type { AgentSession } from '../entities.ts';

export interface ForkArgs {
  threadId: IdOf;
  /** The last message the new thread holds */
  messageId: IdOf;
}

/** Starts a thread that goes on from a message of another, which stays as it is */
export function fork({ threadId, messageId }: ForkArgs, { refuse }: Refusing<'gone'>): { threadId: IdOf } {
  return transact(() => {
    const cut = cutThread(threadId, messageId, 'after');
    if (!cut) throw refuse('gone', 'This message is no longer in the thread');
    const thread = startThreadLike(threadId);

    const copies = sessionsOf(threadId).map((session) => {
      const its = cutSession(session, cut);
      const { provider, cwd, asksFolder, worktreeOf, distrusts, addDirs, allowedTools } = session;
      const { settings, beforePlanning, model, effort, fast } = session;
      // One that was in on nothing of it is to work where the one does that was
      const isElsewhere = its.kept.length === 0 && cut.kept.length > 0;
      const where = { ...(!isElsewhere && { cwd, asksFolder, worktreeOf }), distrusts, addDirs, allowedTools };
      const id = addSession({ thread, provider, ...where, settings, beforePlanning, model, effort, fast });
      return { id, of: session, cut: its };
    });
    const sessions = new Map(copies.map(({ of, id }) => [of.id, id]));
    const turns = new Map(
      cut.kept.map(({ id, session, ref, state, compacts, usage, cost, error, startedAt, endedAt }) => [
        id,
        addTurn({
          thread,
          session: sessions.get(session)!,
          ref,
          state,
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
    const messages = chatCommands.copyMessagesUpTo({
      sourceThreadId: threadId,
      targetThreadId: thread,
      upToMessageId: messageId,
      turns,
    });
    const copyOf = (message: IdOf | undefined) => message && messages.get(message);
    for (const { id, message, reply, compactsFrom } of cut.kept) {
      changeTurn(turns.get(id)!, { message: copyOf(message), reply: copyOf(reply), compactsFrom: copyOf(compactsFrom) });
    }
    const last = cut.kept.at(-1);
    if (last) update(thread, { turn: turns.get(last.id)! });
    // Some of it may have been under way there, and nothing goes on with the copy
    completeMessages(threadQueries.messages(thread), 'stopped');

    holdThread(thread, (held) => ({
      stop() {},
      async run() {
        for (const copy of copies) await copySession(thread, copy, held);
      },
    }));
    emitFlowEvent('thread.fork', { sourceThreadId: threadId, sourceMessageId: messageId, newThreadId: thread });
    return { threadId: thread };
  });
}

/** Starts a thread as another is, but for what was said in it */
function startThreadLike(source: IdOf): IdOf {
  const { topic, instructions, agent } = threadQueries.byId(source)!;
  const { id } = threadCommands.create({
    topic: `Fork ${threadCommands.forkCount(source) + 1} - ${topic || 'Untitled'}`,
    instructions: instructions ?? '',
  });
  threadCommands.linkFork(source, id);
  threadCommands.markAsVisited(id);
  update(id, { agent });
  return id;
}

/** Has an agent copy its session of the other thread. Where it can't, it starts one here, and is told what was said */
async function copySession(
  thread: IdOf,
  { id, of, cut }: { id: IdOf; of: AgentSession; cut: SessionCut },
  held: () => boolean,
): Promise<void> {
  // It was in on nothing of what the thread holds
  if (of.ref === undefined || cut.kept.length === 0) return;
  const provider = providerOf(of.provider);
  let left: SessionLeft | undefined;
  let why = '';
  try {
    left = await provider.fork({ ...(await inputOf(of)), ref: of.ref }, cut);
  } catch (error) {
    why = ` ${errorMessage(error)}`;
  }
  // Taken back meanwhile, the thread holds less than the copy does
  if (!held()) return;
  transact(() => {
    goOnWithLeft(id, cut, left);
    if (left) return;
    const text = `⚠️ Couldn't copy ${provider.name}'s session, so it starts a new one here and is given the conversation so far.${why}`;
    chat.sendSystemMessage({ threadId: thread, text });
  });
}
