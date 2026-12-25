// What the threads hear of beside their commands: from a window, and from Settings.
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { query, write } from '#generated/ears.ts';
import { emitFlowEvent } from '#generated/events.ts';
import { state } from '#generated/state.ts';
import type { Contract } from './contract.ts';
import { chatCommands, chatQueries, threadCommands } from './repository/index.ts';
import { generateAsideText } from './services/aside-text.ts';
import { followSettings } from './statuses-and-tags.ts';

export const threadsSystem: SystemOf<Contract> = state<
  {},
  IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  on: {
    FEATURE_SETTINGS_UPDATED: ({ changes }) => {
      if (changes) followSettings(changes);
    },
    VIEW_THREAD: ({ threadId, left = threadId }, { now }) => {
      // Either may be of a thread that was just deleted. The one that was left comes after the one that is shown in the lists
      const there = query.ids([threadId, left] as IdOf[]).ofType('Thread');
      for (const id of there.ids()) threadCommands.markAsVisited(id, id === threadId ? now : now - 1);
    },
    INTERACTIVE_MSG_RESPONSE: ({ messageId, threadId, response }) => {
      const id = messageId as IdOf;
      const message = chatQueries.messageById(id);
      if (!message) return;
      chatCommands.updateMessageBlockResponse({ messageId: id, response });
      if (message.autoHide) write(id).set('asideText', generateAsideText(message, response));
      emitFlowEvent('interactive.message.response', { messageId: id, threadId: threadId as IdOf, response });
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
