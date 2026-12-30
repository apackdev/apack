import type { EventScope, Read } from '@apackdev/state';
import type { OpenEntity } from '@apackdev/sdk/events';
import {
  canGoBack,
  canGoForward,
  createNavHistory,
  entityIs,
  goBack,
  goForward,
  pushNavHistory,
  type NavHistory,
  type SurfaceLifecycleEvent,
  type TrailClickEvent,
} from '@apackdev/sdk/fe';
import { takeTour } from '#extensions/tour/fe/take-tour.ts';
import { state, type PackNet } from '#generated/fe.ts';
import type { ChatStart, ThreadsSettings } from '../be/types.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import type { OutgoingThreadsEvents } from '#features/threads/be/types.ts';
import type { ThreadsContext, ThreadsInboxEvent } from './contract.ts';
import { keepForm, keepView, keptView, letGoOfForm } from './state/shared.ts';
import { threadsCatalogState } from './state/catalog.ts';
import { threadsActiveChatState, type ActiveChatEvent, type ActiveChatReport, type OpenedBy } from './state/active-chat.ts';
import { keptTabs, threadsTabBarState, type ThreadsTabBarReport } from './state/tab-bar.ts';

// Pointer position tracked while this surface runs.
let mouseX = 0;
let mouseY = 0;

// ---- State Shape ----

interface ThreadsRootData extends ThreadsContext {
  navHistory: NavHistory<string>;
  /** The thread whose tab is up, if any is */
  openId: ThreadRow['id'] | undefined;
  /** The one the dashboard shows as it was read last, for its breadcrumb: the thread before it until this one is read */
  opened: ThreadRow | undefined;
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
  | {
      type: 'OPEN_THREAD_CHAT';
      threadId: string;
      /** The user, where nothing else is said */
      by?: OpenedBy;
    };

/** What the window's commands have done (`palette` of the feature): by the chat, but for the last of them */
type ThreadsCommandEvent =
  | { type: 'DICTATE' }
  | { type: 'DICTATION_ENDED' }
  | { type: 'TOGGLE_QUICK_PROMPTS' }
  | { type: 'TOGGLE_THREADS' }
  | { type: 'TOGGLE_RECENT_THREADS' }
  | { type: 'CLOSE_ACTIVE_TAB' }
  | { type: 'TAKE_TOUR' };

type ThreadsEvents =
  | OutgoingThreadsEvents
  | ThreadsInboxEvent
  | ThreadsRouteEvent
  | ThreadsCommandEvent
  | ActiveChatReport
  | ThreadsTabBarReport
  | OpenEntity
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: ThreadsSettings }
  | Extract<SurfaceLifecycleEvent, { type: 'SURFACE_STARTED' }>
  | TrailClickEvent;

export type ThreadsShape = {
  data: ThreadsRootData;
  calls: {
    /** With the thread that was up when the window was last open */
    chatStart: { readonly single: { readonly wasUp: string | undefined } };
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

type ThreadsScope = EventScope<ThreadsShape, '', ThreadsEvents, PackNet>;

/** Hands on what is the chat's to hear */
function toChat(event: ActiveChatEvent, { tell, child }: ThreadsScope): void {
  tell(child('activeChat'), event);
}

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

// ---- State Machine ----

const threadsState = state<ThreadsShape, ThreadsEvents>()({
  initial: 'list',
  data: {
    navHistory: createNavHistory('list'),
    openId: undefined,
    opened: undefined,
    hasChat: true,
  },
  run: () => {
    const { at, parentThreadId } = keptView();
    // What was written in the form is there again too (`useDraft`), and nothing in a list tells of it
    if (at === 'create') return { at, data: { navHistory: createNavHistory('create'), ...createStart(parentThreadId) } };
    if (at !== 'list') return { at, data: { navHistory: createNavHistory(at) } };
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
      done: (outcome, { tell, child, raise, input: { wasUp } }) => {
        if (!outcome.ok) return;
        const start: ChatStart = outcome.value;

        tell(child('catalog'), { type: 'SETTINGS_UPDATED', settings: start.settings });

        const threadToLoad = wasUp ?? start.currentThreadId;
        if (threadToLoad) raise({ type: 'OPEN_THREAD_CHAT', threadId: threadToLoad, by: 'window' });
      },
    }),
  }),
  on: {
    SURFACE_STARTED: ({ ownsAppLayout }, { call, tell, child }) => {
      // Read now: the tabs of the pinned threads, which come before the answer, are kept as they come
      call('chatStart', { wasUp: keptTabs().active });
      if (ownsAppLayout) tell(child('tabBar'), { type: 'KEEP_TABS' });
      return { data: { hasChat: ownsAppLayout } };
    },
    FEATURE_SETTINGS_UPDATED: (event, { tell, child }) => {
      tell(child('catalog'), { type: 'SETTINGS_UPDATED', settings: event.settings });
    },
    OPEN_ENTITY: (event, { raise }) => {
      if (entityIs<'Thread'>({ event }, { entity: 'Thread' })) raise({ type: 'SELECT_THREAD', id: event.id });
    },
    SELECT_THREAD: (event, { data, tell }) => {
      tell('threads', { type: 'VIEW_THREAD', threadId: event.id });
      return { at: 'view', data: { ...viewStart(event.id), navHistory: pushNavHistory(data.navHistory, `view:${event.id}`) } };
    },
    VIEW_THREAD: (event, { raise }) => {
      raise({ type: 'SELECT_THREAD', id: event.threadId });
    },
    SHOW_THREAD: ({ threadId }, { raise }) => {
      raise({ type: 'OPEN_THREAD_CHAT', threadId, by: 'flow' });
    },
    OPEN_THREAD_CHAT: (event, { data, tell, child }) => {
      const by = ('by' in event && event.by) || 'user';
      tell(child('tabBar'), { type: 'ENSURE_TAB', threadId: event.threadId });
      tell(child('activeChat'), { type: 'OPEN_CHAT', threadId: event.threadId, by });
      const openId = event.threadId as ThreadRow['id'];
      // The chat a window opens with stands beside the page it was left on
      if (by === 'window') return { data: { openId } };
      if (data.hasChat && by === 'user') tell({ surface: 'host/application' }, { type: 'SHOW_CHAT' });
      return {
        at: 'dashboard',
        data: { openId, navHistory: pushNavHistory(data.navHistory, 'dashboard') },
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
    DICTATE: toChat,
    DICTATION_ENDED: toChat,
    TOGGLE_QUICK_PROMPTS: (event, scope) => toChat({ ...event, cursor: { x: mouseX, y: mouseY } }, scope),
    TOGGLE_THREADS: toChat,
    TOGGLE_RECENT_THREADS: toChat,
    CLOSE_ACTIVE_TAB: (event, { tell, child }) => {
      tell(child('tabBar'), event);
    },
    TAKE_TOUR: () => void takeTour(),
    // External broadcasts & inbox events fanned out to owning orthogonal children
    SELECT_ARTIFACT: (event, { tell, child }) => {
      tell(child('tabBar'), event);
    },
    MESSAGE_TEXT_APPENDED: toChat,
    OPEN_MESSAGE: toChat,
    // Child-to-root coordination reports
    THREAD_DROP_TAB: ({ threadId }, { tell, child }) => {
      tell(child('tabBar'), { type: 'DROP_TAB', threadId });
    },
    CHAT_OPEN_THREAD: ({ threadId }, { raise }) => {
      raise({ type: 'OPEN_THREAD_CHAT', threadId });
    },
    TAB_DROPPED: ({ threadId, next }, { tell, child }) => {
      // Switch activeChat in place without changing root page state (`list`/`kanban` stays where the user is).
      tell(child('activeChat'), next ? { type: 'OPEN_CHAT', threadId: next, by: 'closing' } : { type: 'CLOSE_CHAT', threadId });
      return { data: { openId: next as ThreadRow['id'] | undefined } };
    },
  },
  states: {
    dashboard: {
      run: () => keepView('dashboard'),
      follows: (follow) => ({
        opened: follow('threads', 'threads', {
          from: ['openId'],
          args: ({ openId }) => openId !== undefined && { filter: { ids: [openId] } },
          updated: (update) => (update.ok ? { data: { opened: update.value.threads[0] } } : undefined),
        }),
      }),
    },
    list: { run: () => keepView('list') },
    kanban: { run: () => keepView('kanban') },
    create: { data: createStart(), run: ({ data }) => keepForm(data.parentThreadId) },
    view: {
      data: viewStart(''),
      run: () => letGoOfForm(),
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
