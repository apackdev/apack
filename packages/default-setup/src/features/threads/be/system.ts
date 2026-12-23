import { isRefusal } from '@apackdev/state';
import { featureSettings } from '#generated/settings.ts';
import { services } from '#generated/services.ts';
import { state } from '#generated/state.ts';
import { currentClient, type ContractAsks, type IncomingOnlyEventsOf, type NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents, StateMatchesContract } from '@apackdev/sdk/framework';

import { write, type EARS } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import type { Contract } from './contract.ts';
import type { MessageEntity, ThreadContext } from './types.ts';
import { toMap, toIdentifierSet, mapScalar, mapArray } from '@apackdev/sdk/utils';
import { generateAsideText } from './services/chat.ts';
import { createLogger } from '@apackdev/sdk/logger';

import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('threads');

/** Synchronously stop any live Claude or Codex turn running for `threadId` before mutating/deleting its rows. */
function stopActiveThreadTurns(threadId: string): void {
  try {
    services.cli?.claudeCode?.endTurn?.(threadId);
  } catch {
    /* already gone */
  }
  try {
    services.codex?.endTurn?.(threadId);
  } catch {
    /* already gone */
  }
}

/**
 * How many turns of the app server's thread these messages are of. A user's message is not one turn each: one stopped as
 * it was starting or cancelled while it waited has none, and carrying out a plan is a turn nobody wrote a message for
 */
const codexTurnsIn = (messages: { context?: Record<string, unknown> }[]) =>
  messages.filter(({ context }) => context?.agent === 'Codex' && context.startedTurn).length;

/**
 * What deleting a thread's last messages took with it, by agent: each agent's flow leaves a revert alone when none of
 * its own messages went, and Codex, which has no id for a message, is told how many of its turns to roll back
 */
function deletedTurns(before: ReadonlyArray<Partial<MessageEntity>>, deletedIds: readonly string[]) {
  const ids = new Set(deletedIds);
  const deleted = before.filter(({ id }) => id !== undefined && ids.has(id));
  return {
    deletedUserMessageCount: deleted.filter(({ sender }) => sender === 'user').length,
    agents: {
      claudeCode: deleted.some(({ context }) => Boolean(context?.cliUuid) || context?.agent === 'Claude Code'),
      codex: deleted.some(({ context }) => context?.agent === 'Codex'),
    },
    codexDeletedTurnCount: codexTurnsIn(deleted),
  };
}

export const threadsSystem = state<
  {},
  IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  on: {
    FEATURE_SETTINGS_UPDATED: ({ changes }) => {
      const firstStatusLabel = (): string | undefined => featureSettings.forFeature('threads').get()?.statuses?.[0]?.label;

      if (!changes) return;

      const sBlock = changes.statuses;
      const sRenames = toMap(sBlock?.renames);
      const sRemoved = toIdentifierSet(sBlock?.removed, (item) => String(item.label));
      const statusNeedsWork = sRenames.size || sRemoved.size;

      const statusFallback = () => firstStatusLabel();

      const tBlock = changes.tags;
      const tRenames = toMap(tBlock?.renames);
      const tRemoved = toIdentifierSet(tBlock?.removed, (item) => String(item.name));
      const tagNeedsWork = tRenames.size || tRemoved.size;

      if (statusNeedsWork || tagNeedsWork) {
        for (const th of repository.threadQueries.all()) {
          const patch: { status?: string; tags?: string[] } = {};

          if (statusNeedsWork) {
            const nextStatus = mapScalar(th.status, sRenames, sRemoved, statusFallback);
            if (nextStatus !== th.status && nextStatus) {
              patch.status = nextStatus;
            }
          }

          if (tagNeedsWork) {
            const { next: nextTags, changed } = mapArray(th.tags, tRenames, tRemoved);
            if (changed) {
              patch.tags = nextTags;
            }
          }

          if (Object.keys(patch).length) {
            repository.threadCommands.update(th.id, patch);
          }
        }
      }
    },
    THREAD_DELETED: () => {
      // Internal notification (e.g., refresh chat if active thread deleted)
    },
    CLIENT_CONNECTED: () => {},
    VIEW_THREAD: ({ threadId }) => {
      repository.threadCommands.markAsVisited(threadId as EARS.EntityId);
    },
    INTERACTIVE_MSG_RESPONSE: ({ messageId, threadId, response }, { tell }) => {
      try {
        if (!repository.chatQueries.messageById(messageId as EARS.EntityId)) return;

        repository.chatCommands.updateMessageBlockResponse({
          messageId: messageId as EARS.EntityId,
          response,
        });

        // Compute aside text for autoHide messages
        const message = repository.chatQueries.messageById(messageId as EARS.EntityId);
        if (message?.autoHide) {
          const asideText = generateAsideText(message, response);
          write(messageId as EARS.EntityId).set('asideText', asideText);
        }

        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'interactive.message.response',
          payload: { messageId, threadId, response },
        });
      } catch (err) {
        logger.error('forwardInteractiveMessageResponse failed', { error: err });
      }
    },
    REVERT_THREAD: ({ messageId, threadId, restoreFiles, userCliUuid }, { tell }) => {
      try {
        const beforeMessages = repository.chatQueries.threadData(threadId as EARS.EntityId)?.messages ?? [];

        // Stop active processes before soft-deleting so nothing races
        // against the deletion (e.g. a stream consumer writing to messages).
        stopActiveThreadTurns(threadId);

        const deletion = repository.chatCommands.softDeleteMessagesAfter({
          threadId: threadId as EARS.EntityId,
          messageId: messageId as EARS.EntityId,
        });
        const deleted = deletedTurns(beforeMessages, deletion.deletedIds);

        // Unified `thread.revert` brain event — the `kind` discriminator
        // tells the claude-code flow which variant to run.
        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'thread.revert',
          payload: {
            threadId,
            messageId,
            kind: restoreFiles ? 'rewind' : 'revert',
            deletedMessageIds: deletion.deletedIds,
            ...deleted,
            ...(restoreFiles && userCliUuid ? { userCliUuid } : {}),
          },
        });
      } catch (err) {
        logger.error('revertThread failed', { error: err });
      }
    },
    SUMMARIZE_THREAD: ({ messageId, threadId }, { tell }) => {
      try {
        const beforeMessages = repository.chatQueries.threadData(threadId as EARS.EntityId)?.messages ?? [];

        // Stop active processes before soft-deleting (same as revert).
        stopActiveThreadTurns(threadId);

        // The message and everything after it disappear from the visible
        // transcript, then a synthetic `/compact` turn runs against the
        // truncated session.
        const deletion = repository.chatCommands.softDeleteMessagesAfter({
          threadId: threadId as EARS.EntityId,
          messageId: messageId as EARS.EntityId,
        });
        const deleted = deletedTurns(beforeMessages, deletion.deletedIds);

        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'thread.revert',
          payload: { threadId, messageId, kind: 'summarize', deletedMessageIds: deletion.deletedIds, ...deleted },
        });
      } catch (err) {
        logger.error('summarizeThread failed', { error: err });
      }
    },
    TOGGLE_COMPACTED: ({ markerId, compacted }) => {
      repository.chatCommands.toggleMarkerCompacted(markerId as EARS.EntityId, compacted);
    },
    DELETE_MESSAGE: ({ messageId }) => {
      if (!repository.chatQueries.messageById(messageId as EARS.EntityId)) return;
      write(messageId as EARS.EntityId).destroy();
    },
    PAUSE_TURN: ({ threadId }, { tell }) => {
      tell('brain', {
        type: 'TRIGGER_BRAIN_EVENT',
        eventType: 'user.thread.pause',
        payload: { threadId },
      });
    },
    FORWARD_BRAIN_EVENT: ({ eventType, payload }, { tell }) => {
      tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType, payload });
    },
  },
  answers: {
    GET_CHAT_START: () => repository.chatQueries.chatStart(),
    OPEN_THREAD_CHAT: ({ threadId, restore }, { refuse }) => {
      try {
        services.chat.visitThread(threadId as EARS.EntityId, { restore });
      } catch (err) {
        logger.warn('Thread not found for chat open, skipping', { threadId });
        throw refuse('not-found', errorMessage(err), { threadId });
      }
    },
    USER_MSG: (args, { broadcast, tell }) => {
      try {
        const client = currentClient();
        const { text, mode, phase, threadId: providedThreadId, references, cwdOverride, forceDirectoryPicker } = args;

        let threadId: EARS.EntityId;
        let started = false;

        if (!providedThreadId) {
          const result = repository.chatCommands.createThreadFromMessage(text);
          threadId = result.threadId;
          started = true;

          logger.info('Created new thread for user message', {
            threadId,
            shortCode: result.threadData.shortCode,
          });

          repository.threadCommands.markAsVisited(threadId);
        } else {
          threadId = providedThreadId as EARS.EntityId;
        }

        const messageResult = repository.chatCommands.addMessage({
          threadId,
          text,
          sender: 'user',
          references,
          ...(mode ? { context: { agent: mode } } : {}),
        });

        // A window that asked opens the thread from its answer. One no window asked for (a flow's) is shown to every window
        if (started && !client) broadcast('threads', { type: 'SHOW_THREAD', threadId });

        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'user.message',
          payload: {
            text,
            mode,
            phase,
            threadId,
            messageId: messageResult.id,
            ...(references && { references }),
            ...(cwdOverride && { cwdOverride }),
            ...(forceDirectoryPicker && { forceDirectoryPicker }),
          },
        });
        return { threadId, started };
      } catch (err) {
        logger.error('forwardUserMessage failed', { error: err });
        throw err;
      }
    },
    USER_COMMAND: (args, { broadcast, tell }) => {
      try {
        const client = currentClient();
        const { command, text, mode, phase, threadId: providedThreadId, references, cwdOverride } = args;

        let threadId: EARS.EntityId;
        let started = false;

        if (!providedThreadId) {
          const topicText = text ? `/${command} ${text}` : `/${command}`;
          const result = repository.chatCommands.createThreadFromMessage(topicText);
          threadId = result.threadId;
          started = true;

          logger.info('Created new thread for user command', {
            threadId,
            command,
            shortCode: result.threadData.shortCode,
          });

          repository.threadCommands.markAsVisited(threadId);
        } else {
          threadId = providedThreadId as EARS.EntityId;
        }

        const messageResult = repository.chatCommands.addMessage({
          threadId,
          text: text ? `/${command} ${text}` : `/${command}`,
          sender: 'user',
          references,
          isCommand: true,
          command,
          ...(mode ? { context: { agent: mode } } : {}),
        });

        if (started && !client) broadcast('threads', { type: 'SHOW_THREAD', threadId });

        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'user.command',
          payload: {
            command,
            text,
            mode,
            phase,
            threadId,
            messageId: messageResult.id,
            ...(references && { references }),
            ...(cwdOverride && { cwdOverride }),
          },
        });
        return { threadId, started };
      } catch (err) {
        logger.error('forwardUserCommand failed', { error: err });
        throw err;
      }
    },
    FORK_THREAD: (args, { broadcast, tell, refuse }) => {
      const client = currentClient();
      const { messageId, threadId, threadTopic } = args;
      if (!threadId) throw refuse('invalid', 'There is no thread to fork from');

      const forkContext: ThreadContext = {};

      try {
        const sourceMessages = repository.chatQueries.threadData(threadId as EARS.EntityId)?.messages ?? [];
        const sourceIndex = sourceMessages.findIndex((m) => m.id === messageId);
        const codexTurnsAfterFork = sourceIndex >= 0 ? codexTurnsIn(sourceMessages.slice(sourceIndex + 1)) : 0;
        const originalTopic = threadTopic || 'Untitled';

        const forkCount = repository.threadCommands.forkCount(threadId as EARS.EntityId);
        const forkTopic = `Fork ${forkCount + 1} - ${originalTopic}`;

        const created = services.chat.createThread({ topic: forkTopic, instructions: '' });
        if (!created) throw refuse('not-created', 'Failed to create thread');

        repository.threadCommands.linkFork(threadId as EARS.EntityId, created.id);

        repository.chatCommands.copyMessagesUpTo({
          sourceThreadId: threadId as EARS.EntityId,
          targetThreadId: created.id,
          upToMessageId: messageId,
        });

        // Set forkPending on the NEW thread so chat actions queue messages
        // until the async handle-fork actions finish persisting session state.
        const sourceThread = repository.threadQueries.byId(threadId as EARS.EntityId);
        const sourceContext = sourceThread?.context ?? {};
        for (const [key, value] of Object.entries(sourceContext)) {
          if (value && typeof value === 'object') {
            forkContext[key] = { forkPending: true };
          }
        }
        if (Object.keys(forkContext).length > 0) {
          repository.threadCommands.update(created.id, { context: forkContext });
        }

        services.chat.visitThread(created.id);

        // A window that asked opens the fork from its answer. One no window asked for is shown to every window
        if (!client) broadcast('threads', { type: 'SHOW_THREAD', threadId: created.id });

        tell('brain', {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'thread.fork',
          payload: {
            sourceThreadId: threadId,
            sourceMessageId: messageId,
            newThreadId: created.id,
            codexTurnsAfterFork,
          },
        });
        return { threadId: created.id };
      } catch (err) {
        if (isRefusal(err)) throw err;
        logger.error('forkThread failed', { error: err });
        throw err;
      }
    },
  },
});

const _contractMatches: StateMatchesContract<typeof threadsSystem, Contract> = true;
void _contractMatches;

export default threadsSystem;
