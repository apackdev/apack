import { emitFlowEvent } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { state } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';

import { query, write } from '#generated/ears.ts';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import { threadQueries, threadCommands, chatQueries, chatCommands } from './repository/index.ts';
import type { Contract } from './contract.ts';
import { toMap, toIdentifierSet, mapScalar, mapArray } from '@apackdev/sdk/utils';
import { generateAsideText } from './services/aside-text.ts';
import { createLogger } from '@apackdev/sdk/logger';

const logger = createLogger('threads');

export const threadsSystem: SystemOf<Contract> = state<
  {},
  IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  on: {
    FEATURE_SETTINGS_UPDATED: ({ changes }) => {
      const firstStatusLabel = (): string | undefined => settingsOf('threads').get()?.statuses?.[0]?.label;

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
        for (const th of threadQueries.all()) {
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
            threadCommands.update(th.id, patch);
          }
        }
      }
    },
    VIEW_THREAD: ({ threadId, left = threadId }, { now }) => {
      // Either may be of a thread that was just deleted. The one that was left comes after the one that is shown in the lists
      const there = query.ids([threadId, left] as IdOf[]).ofType('Thread');
      for (const id of there.ids()) threadCommands.markAsVisited(id, id === threadId ? now : now - 1);
    },
    INTERACTIVE_MSG_RESPONSE: ({ messageId, threadId, response }) => {
      try {
        const id = messageId as IdOf;
        const message = chatQueries.messageById(id);
        if (!message) return;
        chatCommands.updateMessageBlockResponse({ messageId: id, response });
        if (message.autoHide) write(id).set('asideText', generateAsideText(message, response));

        emitFlowEvent('interactive.message.response', { messageId: id, threadId: threadId as IdOf, response });
      } catch (err) {
        logger.error('forwardInteractiveMessageResponse failed', { error: err });
      }
    },
    TOGGLE_COMPACTED: ({ markerId, compacted }) => {
      chatCommands.toggleMarkerCompacted(markerId as IdOf, compacted);
    },
    DELETE_MESSAGE: ({ messageId }) => {
      chatCommands.deleteMessage(messageId as IdOf);
    },
  },
  answers: {
    GET_CHAT_START: () => chatQueries.chatStart(),
  },
});
