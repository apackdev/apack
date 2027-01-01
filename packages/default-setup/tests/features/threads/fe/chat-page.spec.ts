// The chat's page of a thread's messages, a view the surface follows. Scrolling to the top asks for a longer page once per
// page and only while there is one. A message opened from a search grows the page of its own thread until the page lists it.
import { expect, it } from 'vitest';
import { system, within, type EventsOf, type ViewHost, type ViewUpdate } from '@apackdev/state';
import { defectGuard, waitFor } from '@apackdev/state/testing';
import threadsState from '#features/threads/fe/state.ts';
import type { threadsActiveChatState } from '#features/threads/fe/state/active-chat.ts';
import type { threadsTabBarState } from '#features/threads/fe/state/tab-bar.ts';

interface WatchedView {
  readonly view: string;
  readonly args: unknown;
  open: boolean;
  readonly push: (update: ViewUpdate<unknown>) => void;
}

function startThreads() {
  const watched: WatchedView[] = [];
  const views: ViewHost = (_feature, view, args, updated) => {
    const entry: WatchedView = { view, args, open: true, push: updated };
    watched.push(entry);
    return () => {
      entry.open = false;
    };
  };
  const guard = defectGuard();
  const sys = system({ side: 'window', views, onDefect: guard.onDefect });
  const told: unknown[] = [];
  sys.attach({
    tell: (_feature, event) => told.push(event),
    ask: () => () => {},
    follow: (_feature, _view, _args, _updated, failed) => {
      failed({ kind: 'unavailable', message: 'not used' });
      return { stop: () => {} };
    },
  });
  const handle = sys.start('default-setup/threads', threadsState);
  const activeChat = sys.child(handle, 'activeChat');
  const tabBar = sys.child(handle, 'tabBar');
  const latest = (view: string) => watched.filter((w) => w.view === view).at(-1)!;
  return {
    sys,
    activeChat,
    /** What it told the threads since this was asked last */
    told: () => told.splice(0),
    asked: (view: string) => watched.filter((w) => w.view === view).map((w) => w.args),
    latest,
    pushPage: (threadId: string, messageIds: string[], hasMore: boolean) =>
      latest('chat').push({ ok: true, value: { id: threadId, messageIds, hasMore } }),
    read: () => sys.read(handle),
    readChat: () => sys.read(activeChat)!,
    send: (event: EventsOf<typeof threadsState>) => sys.send(handle, event),
    sendChat: (event: EventsOf<typeof threadsActiveChatState>) => sys.send(activeChat, event),
    sendTabBar: (event: EventsOf<typeof threadsTabBarState>) => sys.send(tabBar, event),
    cleanup: () => {
      guard.assertNone();
      sys.stop();
      guard[Symbol.dispose]();
    },
  };
}

function openThread(threadId = 'Thread-t1') {
  const ctx = startThreads();
  ctx.send({ type: 'OPEN_THREAD_CHAT', threadId });
  return ctx;
}

it('asks once for a longer page, and not again while that page is loading', () => {
  const ctx = openThread();
  try {
    ctx.pushPage('Thread-t1', ['m-2'], true);
    ctx.sendChat({ type: 'LOAD_MORE_MESSAGES' });
    ctx.sendChat({ type: 'LOAD_MORE_MESSAGES' });
    expect(ctx.asked('chat')).toEqual([
      { threadId: 'Thread-t1', limit: 50 },
      { threadId: 'Thread-t1', limit: 100 },
    ]);
    expect(ctx.readChat().data.messagePagination.isLoading).toBe(true);
  } finally {
    ctx.cleanup();
  }
});

it('asks for nothing, and shows nothing loading, when the thread has no older message', () => {
  const ctx = openThread();
  try {
    ctx.pushPage('Thread-t1', ['m-1'], false);
    ctx.sendChat({ type: 'LOAD_MORE_MESSAGES' });
    expect(ctx.asked('chat')).toEqual([{ threadId: 'Thread-t1', limit: 50 }]);
    expect(ctx.readChat().data.messagePagination.isLoading).toBe(false);
  } finally {
    ctx.cleanup();
  }
});

it('says why the messages could not be read, and asks for the same ones again', () => {
  const ctx = openThread();
  try {
    const page = () => {
      const chat = ctx.readChat();
      return within(chat, 'open.page') ? { failure: chat.data.failure, ...chat.data.messagePagination } : undefined;
    };
    ctx.latest('chat').push({ ok: false, failure: { kind: 'failed', message: 'The data is being replaced' } });
    expect(page()).toEqual({ failure: 'The data is being replaced', hasMore: false, isLoading: false });

    ctx.sendChat({ type: 'READ_AGAIN' });
    expect(page()).toEqual({ failure: undefined, hasMore: false, isLoading: true });
    expect(ctx.asked('chat')).toEqual([
      { threadId: 'Thread-t1', limit: 50 },
      { threadId: 'Thread-t1', limit: 50 },
    ]);

    // One that can be read again by itself does so
    ctx.latest('chat').push({ ok: false, failure: { kind: 'failed', message: 'The data is being replaced' } });
    ctx.pushPage('Thread-t1', ['m-1'], false);
    expect(page()).toEqual({ failure: undefined, hasMore: false, isLoading: false });
  } finally {
    ctx.cleanup();
  }
});

it("grows a message's own thread's page until the page lists it", async () => {
  const ctx = startThreads();
  try {
    ctx.sendChat({ type: 'OPEN_MESSAGE', threadId: 'Thread-t1', messageId: 'm-old' });
    ctx.pushPage('Thread-t1', ['m-new'], true);
    await waitFor(ctx.sys, ctx.activeChat, (v) => within(v, 'open.page') && v.data.chatLimit === 100);
    ctx.pushPage('Thread-t1', ['m-mid', 'm-new'], true);
    await waitFor(ctx.sys, ctx.activeChat, (v) => within(v, 'open.page') && v.data.chatLimit === 150);
    ctx.pushPage('Thread-t1', ['m-old', 'm-mid', 'm-new'], true);
    expect(ctx.asked('chat').map((args) => (args as { limit: number }).limit)).toEqual([50, 100, 150]);
    expect(ctx.readChat().data.focusMessage).toEqual({ threadId: 'Thread-t1', messageId: 'm-old' });
  } finally {
    ctx.cleanup();
  }
});

it('seeks in the thread already open, and gives up where the thread has no more', () => {
  const ctx = openThread();
  try {
    ctx.pushPage('Thread-t1', ['m-new'], false);
    ctx.sendChat({ type: 'OPEN_MESSAGE', threadId: 'Thread-t1', messageId: 'm-gone' });
    expect(ctx.asked('chat')).toHaveLength(1);
    expect(ctx.readChat().data.focusMessage).toBeNull();
  } finally {
    ctx.cleanup();
  }
});

it('stops seeking when another thread opens in its place', () => {
  const ctx = startThreads();
  try {
    ctx.sendChat({ type: 'OPEN_MESSAGE', threadId: 'Thread-t1', messageId: 'm-old' });
    ctx.send({ type: 'OPEN_THREAD_CHAT', threadId: 'Thread-t2' });
    ctx.pushPage('Thread-t2', ['n-1'], true);
    expect(ctx.asked('chat')).toEqual([
      { threadId: 'Thread-t1', limit: 50 },
      { threadId: 'Thread-t2', limit: 50 },
    ]);
    expect(ctx.readChat().data.focusMessage).toBeNull();
  } finally {
    ctx.cleanup();
  }
});

it('has looked at a thread as it is opened, and again as it is left for another, a new one or none', () => {
  const ctx = openThread('Thread-t1');
  try {
    expect(ctx.told()).toEqual([{ type: 'VIEW_THREAD', threadId: 'Thread-t1' }]);
    ctx.send({ type: 'OPEN_THREAD_CHAT', threadId: 'Thread-t2' });
    expect(ctx.told()).toEqual([{ type: 'VIEW_THREAD', threadId: 'Thread-t2', left: 'Thread-t1' }]);
    ctx.sendChat({ type: 'OPEN_CHAT', threadId: 'Thread-t2', by: 'user' });
    expect(ctx.told(), 'it was open').toEqual([{ type: 'VIEW_THREAD', threadId: 'Thread-t2' }]);
    ctx.sendChat({ type: 'START_CHAT', chat: {} });
    ctx.sendChat({ type: 'START_CHAT', chat: {} });
    expect(ctx.told(), 'none was open the second time').toEqual([{ type: 'VIEW_THREAD', threadId: 'Thread-t2' }]);
    ctx.sendChat({ type: 'OPEN_CHAT', threadId: 'Thread-t1', by: 'user' });
    ctx.told();
    ctx.sendChat({ type: 'CLOSE_CHAT', threadId: 'Thread-t2' });
    expect(ctx.told(), 'another one is open').toEqual([]);
    ctx.sendChat({ type: 'CLOSE_CHAT', threadId: 'Thread-t1' });
    expect(ctx.told()).toEqual([{ type: 'VIEW_THREAD', threadId: 'Thread-t1' }]);
  } finally {
    ctx.cleanup();
  }
});

it('goes on with the tab beside it once the open thread is gone, and is empty once the last one is closed', () => {
  const ctx = openThread('Thread-t1');
  try {
    ctx.send({ type: 'OPEN_THREAD_CHAT', threadId: 'Thread-t2' });
    ctx.send({ type: 'VIEW_LIST' });
    ctx.latest('chat').push({ ok: true, value: null });
    expect(ctx.readChat()).toMatchObject({ at: 'open.page', data: { threadId: 'Thread-t1' } });
    ctx.sendTabBar({ type: 'CLOSE_ACTIVE_TAB' });
    expect(ctx.readChat().at).toBe('empty');
    expect(ctx.read().at, 'the page that is shown stays').toBe('list');
  } finally {
    ctx.cleanup();
  }
});
