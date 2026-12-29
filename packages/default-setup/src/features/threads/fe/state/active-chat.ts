// The chat as this window has it: the thread that is open in it with the last of its messages, or one that has not
// started yet. What the user does in it is asked of the agents where they do it (`../chat/chat-actions.ts`).
import { given, within, type Read } from '@apackdev/state';
import type { IdOf } from '@apackdev/sdk/define';
import { state } from '#generated/fe.ts';
import type { AgentThreadData, StreamedText } from '../../be/types.ts';
import type { Where } from '#features/agents/be/agents.ts';
import { noMessages, withMessages, withRow, withText, type MessageStore } from './messages.ts';
import { MESSAGE_PAGE_SIZE, defaultChatThread } from './shared.ts';

/** How a chat that has not started is to start: with which agent, whether with a plan, and in which folder */
export type NewChat = Omit<Where, 'threadId'>;

/**
 * What has a thread come up: the user opens it, the one before it is closed, the window is drawn with the one it had, or it
 * is shown by a flow or an agent
 */
export type OpenedBy = 'user' | 'closing' | 'window' | 'flow';

interface ActiveChatData {
  /** The open thread without its messages. Only its id is known until its view was read, and nothing where none is open */
  currentThread: AgentThreadData;
  /** Where none is open, it is as if the last one had been closed */
  openedBy: OpenedBy;
  messagePagination: { hasMore: boolean; isLoading: boolean };
  /** The message that is scrolled to once it is shown */
  focusMessage: { threadId: string; messageId: string } | null;
  /** Where the pointer was as the quick prompts were opened */
  quickPromptCursor: { x: number; y: number } | null;
  /** What stands beside the chat: every thread, or what was made in the one that is open */
  beside: 'threads' | 'dashboard' | null;
  /** Whether the threads used last are listed */
  isRecentOpen: boolean;
  /** Whether the keys are held that it listens by */
  isDictating: boolean;
  /** How far the user has been shown around, from 0 on, while they are */
  tourStop: number | null;
}

export type ActiveChatReport = { type: 'THREAD_DROP_TAB'; threadId: string } | { type: 'CHAT_OPEN_THREAD'; threadId: string };

export type ActiveChatEvent =
  | { type: 'OPEN_CHAT'; threadId: string; by: OpenedBy }
  /** Closes the chat where this thread is the one that is open in it */
  | { type: 'CLOSE_CHAT'; threadId: string }
  | { type: 'START_CHAT'; folder?: string; pickFolder?: boolean }
  | { type: 'CHOOSE'; choice: Pick<Where, 'agent' | 'plan'> }
  | { type: 'LOAD_MORE_MESSAGES' }
  /** Asks for the messages anew, which could not be read */
  | { type: 'READ_AGAIN' }
  | { type: 'OPEN_MESSAGE'; threadId: string; messageId: string }
  | { type: 'FOCUSED_MESSAGE_SHOWN' }
  | { type: 'TOGGLE_QUICK_PROMPTS'; cursor: { x: number; y: number } }
  | { type: 'CLOSE_QUICK_PROMPTS' }
  /** Shows the threads beside the chat, or takes away whichever of the two stands there */
  | { type: 'TOGGLE_THREADS' }
  | { type: 'SHOW_BESIDE'; beside: ActiveChatData['beside'] }
  | { type: 'TOGGLE_RECENT_THREADS' }
  | { type: 'SHOW_RECENT_THREADS'; isOpen: boolean }
  | { type: 'DICTATE' }
  | { type: 'DICTATION_ENDED' }
  | { type: 'TAKE_TOUR'; stop?: number }
  | { type: 'END_TOUR' }
  | ({ type: 'MESSAGE_TEXT_APPENDED' } & StreamedText);

type ActiveChatShape = {
  data: ActiveChatData;
  reports: ActiveChatReport;
  states: {
    empty: { data: { newChat: NewChat } };
    open: {
      data: MessageStore & { threadId: string };
      states: {
        page: {
          data: {
            chatLimit: number;
            /** Why the messages could not be read */
            failure: string | undefined;
          };
        };
      };
    };
  };
};

const NONE_OPEN = {
  currentThread: defaultChatThread,
  openedBy: 'closing' as OpenedBy,
  messagePagination: { hasMore: false, isLoading: false },
  focusMessage: null,
};

/** No chat is open any more */
const closed = { at: 'empty' as const, data: { ...NONE_OPEN, newChat: {} } };

/**
 * Makes a change, and goes on to look for the message that is `wanted`: there is another page to be read where it is not
 * among those there are. The page is entered again for that: what a view gives can't change what that view is asked for.
 */
function changeAndLookFor<Change extends object>(
  change: Change,
  wanted: Read<ActiveChatData['focusMessage']>,
  { threadId, chatLimit }: { threadId: string; chatLimit: number },
  { messageIds, hasMore }: { messageIds: readonly string[]; hasMore: boolean },
) {
  const isMissing = wanted?.threadId === threadId && !messageIds.includes(wanted.messageId);
  if (isMissing && hasMore) {
    const more = { chatLimit: chatLimit + MESSAGE_PAGE_SIZE, failure: undefined, messagePagination: { hasMore, isLoading: true } };
    return { at: 'open.page' as const, data: { ...change, ...more } };
  }
  const messagePagination = { hasMore, isLoading: false };
  return { data: { ...change, messagePagination, failure: undefined, ...(isMissing && { focusMessage: null }) } };
}

export const threadsActiveChatState = state<ActiveChatShape, ActiveChatEvent>()({
  initial: 'empty',
  data: { ...NONE_OPEN, quickPromptCursor: null, beside: null, isRecentOpen: false, isDictating: false, tourStop: null },
  states: {
    empty: {
      data: { newChat: {} },
      on: {
        CHOOSE: ({ choice }, { data }) => ({ data: { newChat: { ...data.newChat, ...choice } } }),
      },
    },
    open: {
      data: { threadId: given, messageIds: given, messageRows: given, streamed: given },
      initial: 'page',
      follows: (follow) => ({
        messages: follow('threads', 'message', {
          each: 'messageIds',
          args: (id) => ({ id }),
          updated: (update, { key, data }) => (update.ok ? { data: withRow(data, key, update.value) } : undefined),
        }),
      }),
      on: {
        CLOSE_CHAT: ({ threadId }, { data, tell }) => {
          if (data.threadId !== threadId) return;
          tell('threads', { type: 'VIEW_THREAD', threadId });
          return closed;
        },
        // Shown at once. The thread's own row says it a moment later
        CHOOSE: ({ choice }, { data }) => ({ data: { currentThread: { ...data.currentThread, ...choice } } }),
        MESSAGE_TEXT_APPENDED: (streamed, { data }) => ({ data: withText(data, streamed) }),
      },
      states: {
        page: {
          data: { chatLimit: MESSAGE_PAGE_SIZE, failure: undefined },
          follows: (follow) => ({
            chat: follow('threads', 'chat', {
              from: ['threadId', 'chatLimit'],
              args: ({ threadId, chatLimit }) => ({ threadId, limit: chatLimit }),
              updated: (update, { data, report }) => {
                if (!update.ok) {
                  const messagePagination = { ...data.messagePagination, isLoading: false };
                  return { data: { failure: update.failure.message, messagePagination } };
                }
                const { threadId } = data;
                if (update.value === null) {
                  report({ type: 'THREAD_DROP_TAB', threadId });
                  return closed;
                }
                const { messageIds, hasMore, ...currentThread } = update.value;
                const change = { currentThread, ...withMessages(data, messageIds) };
                return changeAndLookFor(change, data.focusMessage, data, { messageIds, hasMore });
              },
            }),
          }),
          on: {
            LOAD_MORE_MESSAGES: (_event, { data }) => {
              const { hasMore, isLoading } = data.messagePagination;
              if (!hasMore || isLoading) return;
              return { data: { chatLimit: data.chatLimit + MESSAGE_PAGE_SIZE, messagePagination: { hasMore, isLoading: true } } };
            },
            READ_AGAIN: (_event, { data: { chatLimit, messagePagination } }) => ({
              at: 'open.page',
              data: { chatLimit, failure: undefined, messagePagination: { ...messagePagination, isLoading: true } },
            }),
            OPEN_MESSAGE: ({ threadId, messageId }, { data, report }) => {
              report({ type: 'CHAT_OPEN_THREAD', threadId });
              const focusMessage = { threadId, messageId };
              const { hasMore, isLoading } = data.messagePagination;
              // What is loading looks for it as it comes, and so does the thread it is in, once that is open
              if (isLoading || threadId !== data.threadId) return { data: { focusMessage } };
              return changeAndLookFor({ focusMessage }, focusMessage, data, { messageIds: data.messageIds, hasMore });
            },
          },
        },
      },
    },
  },
  on: {
    // A thread is looked at as it is opened, and as it is left: what came of it meanwhile was seen here
    OPEN_CHAT: ({ threadId, by }, { data, snapshot, tell }) => {
      const open = within(snapshot, 'open') ? snapshot.data.threadId : undefined;
      tell('threads', { type: 'VIEW_THREAD', threadId, left: open === threadId ? undefined : open });
      if (open === threadId) return;
      // The composer goes on showing the agent it showed until the thread says which it has
      const { agent, plan } = within(snapshot, 'empty') ? snapshot.data.newChat : data.currentThread;
      return {
        at: 'open',
        data: {
          ...noMessages,
          threadId,
          currentThread: { ...defaultChatThread, id: threadId as IdOf, agent, plan },
          openedBy: by,
          messagePagination: { hasMore: false, isLoading: true },
          focusMessage: data.focusMessage?.threadId === threadId ? data.focusMessage : null,
        },
      };
    },
    START_CHAT: ({ folder, pickFolder }, { snapshot, tell }) => {
      if (within(snapshot, 'open')) tell('threads', { type: 'VIEW_THREAD', threadId: snapshot.data.threadId });
      return { at: 'empty', data: { ...NONE_OPEN, newChat: { folder, pickFolder } } };
    },
    OPEN_MESSAGE: ({ threadId, messageId }, { report }) => {
      report({ type: 'CHAT_OPEN_THREAD', threadId });
      return { data: { focusMessage: { threadId, messageId } } };
    },
    FOCUSED_MESSAGE_SHOWN: () => ({ data: { focusMessage: null } }),
    TOGGLE_QUICK_PROMPTS: ({ cursor }, { data }) => ({ data: { quickPromptCursor: data.quickPromptCursor ? null : cursor } }),
    CLOSE_QUICK_PROMPTS: () => ({ data: { quickPromptCursor: null } }),
    TOGGLE_THREADS: (_event, { data }) => ({ data: { beside: data.beside ? null : 'threads' } }),
    SHOW_BESIDE: ({ beside }) => ({ data: { beside } }),
    TOGGLE_RECENT_THREADS: (_event, { data }) => ({ data: { isRecentOpen: !data.isRecentOpen } }),
    SHOW_RECENT_THREADS: ({ isOpen }) => ({ data: { isRecentOpen: isOpen } }),
    DICTATE: () => ({ data: { isDictating: true } }),
    DICTATION_ENDED: () => ({ data: { isDictating: false } }),
    TAKE_TOUR: ({ stop = 0 }) => ({ data: { tourStop: stop } }),
    END_TOUR: () => ({ data: { tourStop: null } }),
  },
});
