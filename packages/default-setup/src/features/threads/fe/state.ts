import { within, type Read, type Value } from '@apackdev/state';
import type { OpenEntity } from '@apackdev/sdk/events';
import {
  canGoBack,
  canGoForward,
  createNavHistory,
  entityIs,
  goBack,
  goForward,
  processHotkeys,
  pushNavHistory,
  type HotkeyEvent,
  type HotkeysMap,
  type NavHistory,
  type SurfaceChrome,
  type SurfaceLifecycleEvent,
  type TrailClickEvent,
} from '@apackdev/sdk/fe';
import type { EARS } from '@apackdev/sdk';
import { state } from '#generated/state.ts';
import type { AgentSettings, ChatStart, ThreadsSettings } from '#generated/types.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import type { OutgoingThreadsEvents } from '#features/threads/be/types.ts';
import type { Contract, ThreadsContext, ThreadsInboxEvent } from './contract.ts';
import { extractChatSettings, getInitialView, persistDashboardView, persistKanbanView, persistListView } from './state/shared.ts';
import { threadsCatalogState } from './state/catalog.ts';
import { threadsActiveChatState, type ActiveChatReport } from './state/active-chat.ts';
import { keptTabs, threadsTabBarState, type ThreadsTabBarReport } from './state/tab-bar.ts';
import { nameOf } from './thread-actions.ts';

// Pointer position tracked while this surface runs.
let mouseX = 0;
let mouseY = 0;

// ---- State Shape ----

interface ThreadsRootData extends ThreadsContext {
  navHistory: NavHistory<string>;
  hotkeys: HotkeysMap;
  /** Whether the chat and its tabs are drawn in this window, which they aren't in a popout */
  hasChat: boolean;
}

interface ThreadsCreateStateData {
  /** The thread the new one is to stand under */
  parentThreadId: ThreadRow['id'] | undefined;
}

interface ThreadsViewStateData {
  viewedId: ThreadRow['id'];
  /** Nothing until it is read */
  viewed: ThreadRow | undefined;
}

type ThreadsRouteEvent =
  | { type: 'SELECT_THREAD'; id: string }
  | { type: 'VIEW_THREAD'; threadId: string }
  | { type: 'SHOW_CREATE_FORM' }
  | { type: 'SHOW_CREATE_FORM_AS_CHILD'; parentThreadId: string }
  | { type: 'CREATE_CHILD_THREAD'; parentThreadId: string }
  | { type: 'VIEW_LIST' }
  | { type: 'VIEW_KANBAN' }
  | { type: 'VIEW_DASHBOARD' }
  | { type: 'NAVIGATE_BACK' }
  | { type: 'NAVIGATE_FORWARD' }
  | { type: 'OPEN_THREAD_CHAT'; threadId: string; restore?: boolean };

type ThreadsEvents =
  | OutgoingThreadsEvents
  | ThreadsInboxEvent
  | ThreadsRouteEvent
  | ActiveChatReport
  | ThreadsTabBarReport
  | OpenEntity
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: ThreadsSettings }
  | Extract<SurfaceLifecycleEvent, { type: 'SURFACE_STARTED' }>
  | HotkeyEvent
  | TrailClickEvent;

type ThreadsShape = {
  data: ThreadsRootData;
  calls: {
    chatStart: { readonly single: void };
  };
  starts: {
    catalog: typeof threadsCatalogState;
    activeChat: typeof threadsActiveChatState;
    tabBar: typeof threadsTabBarState;
  };
  states: {
    dashboard: {};
    list: {};
    kanban: {};
    create: {
      data: ThreadsCreateStateData;
    };
    view: {
      data: ThreadsViewStateData;
    };
  };
};

// ---- Helpers ----

const createStart = (parentThreadId?: string): ThreadsCreateStateData => ({
  parentThreadId: parentThreadId as ThreadRow['id'] | undefined,
});
const viewStart = (viewedId: string): ThreadsViewStateData => ({ viewedId: viewedId as ThreadRow['id'], viewed: undefined });

function navigateHistory(
  data: Read<ThreadsRootData>,
  direction: 'back' | 'forward',
  tell: (to: 'threads', event: { type: 'VIEW_THREAD'; threadId: string }) => void,
) {
  const canMove = direction === 'back' ? canGoBack(data.navHistory) : canGoForward(data.navHistory);
  if (!canMove) return undefined;
  const result = direction === 'back' ? goBack(data.navHistory) : goForward(data.navHistory);
  if (!result) return undefined;

  if (result.entry.startsWith('view:')) {
    const threadId = result.entry.replace('view:', '');
    tell('threads', { type: 'VIEW_THREAD', threadId });
    return { at: 'view' as const, data: { navHistory: result.history, ...viewStart(threadId) } };
  }
  const entry = result.entry;
  if (entry === 'list') return { at: 'list' as const, data: { navHistory: result.history } };
  if (entry === 'kanban') return { at: 'kanban' as const, data: { navHistory: result.history } };
  if (entry === 'dashboard') return { at: 'dashboard' as const, data: { navHistory: result.history } };
  if (entry === 'create') return { at: 'create' as const, data: { navHistory: result.history, ...createStart() } };
  return undefined;
}

// ---- Declarative Chrome ----

export const threadsChrome: SurfaceChrome<Value<ThreadsShape>> = {
  default: { label: 'Threads', target: 'list' },
  states: {
    list: {
      breadcrumb: { label: 'Threads', target: 'list' },
    },
    dashboard: {
      breadcrumb: { label: 'Dashboard', target: 'dashboard' },
    },
    kanban: {
      breadcrumb: { label: 'Board', target: 'kanban' },
    },
    create: {
      breadcrumb: { label: 'New Thread', target: 'create' },
    },
    view: {
      breadcrumb: (snap) => ({
        label: within(snap, 'view') && snap.data.viewed ? nameOf(snap.data.viewed) : 'Thread',
        target: 'view',
      }),
    },
  },
};

// ---- State Machine ----

const threadsState = state<ThreadsShape, ThreadsEvents>()({
  initial: 'list',
  data: {
    navHistory: createNavHistory('list'),
    hotkeys: {},
    hasChat: true,
  },
  run: () => {
    const initial = getInitialView();
    if (initial !== 'list') {
      return { at: initial, data: { navHistory: createNavHistory(initial) } };
    }
  },
  // Follows the pointer for as long as this surface runs, and takes its listener back when it stops.
  setup: () => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const follow = (event: MouseEvent) => {
      mouseX = event.clientX;
      mouseY = event.clientY;
    };
    window.addEventListener('mousemove', follow, { passive: true });
    return () => {
      window.removeEventListener('mousemove', follow);
      mouseX = 0;
      mouseY = 0;
    };
  },
  starts: () => ({
    catalog: threadsCatalogState,
    activeChat: threadsActiveChatState,
    tabBar: threadsTabBarState,
  }),
  calls: ({ single }) => ({
    chatStart: single('threads', 'GET_CHAT_START', {
      args: () => ({}),
      done: (outcome, { tell, child, raise }) => {
        if (!outcome.ok) return;
        const start: ChatStart = outcome.value;
        const extracted = extractChatSettings(start.settings?.chat || { modes: [], hotkeys: {} });

        tell(child('catalog'), { type: 'SETTINGS_UPDATED', settings: start.settings });
        tell(child('activeChat'), { type: 'SETTINGS_UPDATED', settings: start.settings, initial: true });

        const threadToLoad = keptTabs().active ?? start.currentThreadId;
        if (threadToLoad) raise({ type: 'OPEN_THREAD_CHAT', threadId: threadToLoad, restore: true });

        return { data: { hotkeys: extracted.hotkeys } };
      },
    }),
  }),
  on: {
    SURFACE_STARTED: ({ ownsAppLayout }, { call, tell, child }) => {
      call('chatStart');
      if (ownsAppLayout) tell(child('tabBar'), { type: 'KEEP_TABS' });
      return { data: { hasChat: ownsAppLayout } };
    },
    FEATURE_SETTINGS_UPDATED: (event, { tell, child }) => {
      tell(child('catalog'), { type: 'SETTINGS_UPDATED', settings: event.settings });
      tell(child('activeChat'), { type: 'SETTINGS_UPDATED', settings: event.settings });
      const chat = (event.settings as unknown as { chat?: AgentSettings })?.chat;
      if (chat) {
        return { data: { hotkeys: extractChatSettings(chat).hotkeys } };
      }
    },
    OPEN_ENTITY: (event, { raise }) => {
      if (entityIs<Contract['opens']>({ event }, { entity: 'Thread' })) raise({ type: 'SELECT_THREAD', id: event.id });
    },
    SELECT_THREAD: (event, { data, tell }) => {
      tell('threads', { type: 'VIEW_THREAD', threadId: event.id });
      return { at: 'view', data: { ...viewStart(event.id), navHistory: pushNavHistory(data.navHistory, `view:${event.id}`) } };
    },
    VIEW_THREAD: (event, { raise }) => {
      raise({ type: 'SELECT_THREAD', id: event.threadId });
    },
    SHOW_THREAD: (event, { data, tell, child }) => {
      tell(child('tabBar'), { type: 'ENSURE_TAB', threadId: event.threadId });
      tell(child('activeChat'), { type: 'OPEN_CHAT', threadId: event.threadId, restore: event.restore, askBackend: false });
      return {
        at: 'dashboard',
        data: { navHistory: pushNavHistory(data.navHistory, 'dashboard') },
      };
    },
    OPEN_THREAD_CHAT: (event, { data, tell, child }) => {
      const restore = 'restore' in event ? event.restore : undefined;
      tell(child('tabBar'), { type: 'ENSURE_TAB', threadId: event.threadId });
      tell(child('activeChat'), { type: 'OPEN_CHAT', threadId: event.threadId, restore, askBackend: true });
      // The chat a window opens with stands beside the page it was left on
      if (restore) return;
      return {
        at: 'dashboard',
        data: { navHistory: pushNavHistory(data.navHistory, 'dashboard') },
      };
    },
    SHOW_CREATE_FORM: (_event, { data }) => ({
      at: 'create',
      data: {
        ...createStart(),
        navHistory: pushNavHistory(data.navHistory, 'create'),
      },
    }),
    SHOW_CREATE_FORM_AS_CHILD: (event) => ({
      at: 'create',
      data: createStart(event.parentThreadId),
    }),
    CREATE_CHILD_THREAD: (event, { raise }) => {
      raise({ type: 'SHOW_CREATE_FORM_AS_CHILD', parentThreadId: event.parentThreadId });
    },
    VIEW_LIST: (_event, { data }) => ({
      at: 'list',
      data: { navHistory: pushNavHistory(data.navHistory, 'list') },
    }),
    VIEW_KANBAN: (_event, { data }) => ({
      at: 'kanban',
      data: { navHistory: pushNavHistory(data.navHistory, 'kanban') },
    }),
    VIEW_DASHBOARD: (_event, { data }) => ({
      at: 'dashboard',
      data: { navHistory: pushNavHistory(data.navHistory, 'dashboard') },
    }),
    NAVIGATE_BACK: (_event, { data, tell }) => navigateHistory(data, 'back', tell),
    NAVIGATE_FORWARD: (_event, { data, tell }) => navigateHistory(data, 'forward', tell),
    TRAIL_CLICK: (event, { data }) => {
      if (event.target === 'list') return { at: 'list', data: { navHistory: pushNavHistory(data.navHistory, 'list') } };
      if (event.target === 'kanban') return { at: 'kanban', data: { navHistory: pushNavHistory(data.navHistory, 'kanban') } };
      if (event.target === 'create')
        return { at: 'create', data: { ...createStart(), navHistory: pushNavHistory(data.navHistory, 'create') } };
      if (event.target === 'view') return;
      if (event.target === 'dashboard') return { at: 'dashboard', data: { navHistory: pushNavHistory(data.navHistory, 'dashboard') } };
    },
    HOTKEY_PRESSED: (event, { data, tell, child }) => {
      // Without the chat no tab is there to close, and the key that closes one is left to the popout, which closes by it
      const actionType = processHotkeys(event, data.hasChat ? data.hotkeys : { ...data.hotkeys, closeTab: null }, {
        quickPrompts: 'TOGGLE_QUICK_PROMPTS',
        closeTab: 'CLOSE_ACTIVE_TAB',
      });
      if (actionType === 'TOGGLE_QUICK_PROMPTS') {
        tell(child('activeChat'), { type: 'TOGGLE_QUICK_PROMPTS', cursor: { x: mouseX, y: mouseY } });
      } else if (actionType === 'CLOSE_ACTIVE_TAB') {
        tell(child('tabBar'), { type: 'CLOSE_ACTIVE_TAB' });
      }
    },
    // External broadcasts & inbox events fanned out to owning orthogonal children
    FLASH_CHAT_STATE: (event, { tell, child }) => {
      tell(child('catalog'), event);
    },
    SELECT_ARTIFACT: (event, { tell, child }) => {
      tell(child('tabBar'), event);
    },
    SET_MODE: (event, { tell, child }) => {
      tell(child('activeChat'), event);
    },
    SET_PHASE: (event, { tell, child }) => {
      tell(child('activeChat'), event);
    },
    MESSAGE_TEXT_APPENDED: (ev, { tell, child }) => {
      tell(child('activeChat'), ev);
    },
    MESSAGE_BLOCK_TEXT_APPENDED: (ev, { tell, child }) => {
      tell(child('activeChat'), ev);
    },
    OPEN_MESSAGE: (event, { tell, child }) => {
      tell(child('activeChat'), event);
    },
    // Child-to-root coordination reports
    THREAD_DROP_TAB: ({ threadId }, { tell, child }) => {
      tell(child('tabBar'), { type: 'DROP_TAB', threadId });
    },
    CHAT_SHOW_THREAD: ({ threadId }, { raise }) => {
      raise({ type: 'SHOW_THREAD', threadId: threadId as EARS.EntityId });
    },
    CHAT_OPEN_THREAD: ({ threadId, restore }, { raise }) => {
      raise({ type: 'OPEN_THREAD_CHAT', threadId, restore });
    },
    TAB_DROPPED: ({ threadId, next }, { tell, child }) => {
      // Switch activeChat in place without changing root page state (`list`/`kanban` stays where the user is).
      if (next) tell(child('activeChat'), { type: 'OPEN_CHAT', threadId: next, askBackend: true });
      else tell(child('activeChat'), { type: 'CLOSE_IF_MATCHING', threadId });
    },
  },
  states: {
    dashboard: { run: () => persistDashboardView() },
    list: { run: () => persistListView() },
    kanban: { run: () => persistKanbanView() },
    create: { data: createStart() },
    view: {
      data: viewStart(''),
      follows: (follow) => ({
        viewed: follow('threads', 'threads', {
          from: ['viewedId'],
          args: ({ viewedId }) => ({ filter: { ids: [viewedId] } }),
          updated: (update) => {
            if (!update.ok) return;
            const [viewed] = update.value.threads;
            return viewed ? { data: { viewed } } : { at: 'list' as const };
          },
        }),
      }),
    },
  },
});

export default threadsState;
