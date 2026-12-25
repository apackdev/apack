import { expect, it, vi } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { startApp, type TestView } from '@apackdev/tools/testing/harness';
import { addSession, addTurn, changeTurn } from '#features/agents/be/repository.ts';
import { transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { ref } from '#generated/ref.ts';
import { chatCommands, threadCommands } from '#features/threads/be/repository/index.ts';
import type { ChatPage } from '#features/threads/be/types.ts';
import type { Message } from '#features/threads/entities.ts';
import { appendMessageText } from '#features/threads/be/services/chat.ts';
import { MESSAGE_PAGE_SIZE } from '#features/threads/fe/state/shared.ts';
import { enforceWriterUnits, startStorage } from '../../../storage-work.ts';

function seedChat() {
  return transact(() => {
    const threadId = threadCommands.create({ topic: 'Paged chat', instructions: '' }).id;
    const say = (text: string, sender: 'assistant' | 'user') => {
      const { id } = chatCommands.addMessage({ threadId, text, sender, skipRelink: true });
      return { id, text, sender };
    };
    const history = Array.from({ length: 2 * MESSAGE_PAGE_SIZE }, (_, i) => say(`Message ${i}`, i % 2 ? 'assistant' : 'user'));
    const queued = ['first', 'second', 'third'].map((text) => {
      const message = say(text, 'user');
      chatCommands.updateMessageState({ messageId: message.id, updates: { status: 'queued' } });
      return { ...message, status: 'queued' };
    });
    return { threadId, history, queued };
  });
}

interface ChatWindow {
  page: TestView<ChatPage | null>;
  messages: Map<IdOf, TestView<Message | null>>;
}

it('shares a page across windows, loads only older messages and follows one streamed reply', async () => {
  // A page-size change needs a new workload version before the two reports are comparable.
  expect(MESSAGE_PAGE_SIZE).toBe(50);
  const { threadId, history, queued } = seedChat();
  const app = await startApp({ systems: ['threads'] });
  using watched = vi.spyOn(boundEars(), 'watch');
  const subscriptions: TestView<unknown>[] = [];
  const deliveries = () => subscriptions.reduce((sum, view) => sum + view.updates.length, 0);

  // A cached view can deliver without running, and a run that returns an equal value never delivers.
  const measure = async <T>(action: () => Promise<T>) => {
    const before = deliveries();
    let result: T;
    const finish = startStorage();
    let measured: ReturnType<typeof finish>;
    try {
      result = await action();
    } finally {
      measured = finish();
    }
    const { sites, totals, watches } = measured.report;
    const runs = (view: 'chat' | 'message') => watches.find((w) => w.label === `${ref('threads')} · ${view}`)?.runs ?? 0;
    const work = {
      ...app.viewStats(),
      deliveries: deliveries() - before,
      pageRuns: runs('chat'),
      messageRuns: runs('message'),
      watchReads: sites.filter((site) => site.watch && site.kind === 'read').reduce((sum, site) => sum + site.calls, 0),
      ...measured.work,
    };
    expect(work.pageRuns + work.messageRuns).toBe(totals.watchRuns.calls);
    if (totals.watchRuns.calls) expect(work.watchReads).toBeGreaterThan(0);
    return { result, work };
  };

  // As in active-chat, changing the limit replaces the page and retains subscriptions to common ids.
  const open = (limit: number, previous?: ChatWindow) =>
    measure(async () => {
      previous?.page.stop();
      const page = app.watchView<ChatPage | null>('threads', 'chat', { threadId, limit });
      subscriptions.push(page);
      const update = await page.next();
      const expected = [...history.slice(-limit), ...queued];
      if (!update.ok) throw new Error(update.error);
      if (!update.value) throw new Error('Expected a chat page');
      expect(update.value).toMatchObject({
        id: threadId,
        topic: 'Paged chat',
        hasMore: limit < history.length,
        messageIds: expected.map((m) => m.id),
      });
      const messages = new Map(previous?.messages);
      for (const id of update.value.messageIds) {
        if (messages.has(id)) continue;
        const view = app.watchView<Message | null>('threads', 'message', { id });
        messages.set(id, view);
        subscriptions.push(view);
      }
      for (const row of expected) {
        const view = messages.get(row.id)!;
        const message = previous?.messages.has(row.id) ? view.updates.at(-1) : await view.next();
        expect(message).toMatchObject({ ok: true, value: row });
      }
      return { page, messages };
    });

  const visible = MESSAGE_PAGE_SIZE + queued.length;
  const first = await open(MESSAGE_PAGE_SIZE);
  expect(first.work).toMatchObject({
    views: visible + 1,
    subscriptions: visible + 1,
    deliveries: visible + 1,
    pageRuns: 1,
    messageRuns: visible,
  });
  // Two page reads, then at most the row and the block and text edges for each plain message.
  expect(first.work.readCalls).toBeLessThanOrEqual(2 + 3 * visible);

  const second = await open(MESSAGE_PAGE_SIZE);
  expect(second.work).toMatchObject({
    views: visible + 1,
    subscriptions: 2 * (visible + 1),
    deliveries: visible + 1,
    pageRuns: 0,
    messageRuns: 0,
    readCalls: 0,
  });

  const expanded = await open(2 * MESSAGE_PAGE_SIZE, first.result);
  expect(expanded.work).toMatchObject({
    views: history.length + queued.length + 2,
    subscriptions: 2 * (visible + 1) + MESSAGE_PAGE_SIZE,
    deliveries: MESSAGE_PAGE_SIZE + 1,
    pageRuns: 1,
    messageRuns: MESSAGE_PAGE_SIZE,
  });
  expect(expanded.work.readCalls).toBeLessThanOrEqual(2 + 3 * MESSAGE_PAGE_SIZE);

  for (const { work } of [first, second, expanded]) {
    expect(work).toMatchObject({ units: 0, writeOps: 0 });
  }

  using _units = enforceWriterUnits();
  const reply = history.at(-1)!;
  const suffix = ' continued';
  const appended = await measure(async () => {
    appendMessageText(reply.id, reply.text.length, suffix);
    for (const chat of [second.result, expanded.result]) {
      expect(await chat.messages.get(reply.id)!.next()).toMatchObject({
        ok: true,
        value: { id: reply.id, text: reply.text + suffix },
      });
    }
    // The bus can settle while an unchanged page is still scheduled. Wait for every real watch.
    expect(watched.mock.results).toHaveLength(expanded.work.views);
    await Promise.all(
      watched.mock.results.map((result) => {
        if (result.type !== 'return') throw new Error('Failed to start a chat watch');
        return result.value.caughtUp();
      }),
    );
  });
  expect(appended.work).toMatchObject({ pageRuns: 0, messageRuns: 1, deliveries: 2, units: 1 });
  expect(appended.work.watchReads).toBeLessThanOrEqual(4);
});

it('says what the thread is set to and what its agent does, and follows a turn that ends', async () => {
  // First, since a turn that is under way as the app starts is over
  const app = await startApp({ systems: ['threads'] });
  const thread = { topic: 'Active', instructions: 'Check the build', pinned: true };
  const created = threadCommands.create(thread);
  const threadId = created.id;
  const message = chatCommands.addMessage({ threadId, sender: 'user', text: 'Start' });
  const turn = transact(() => {
    write(threadId).setMany({ agent: 'codex', plan: true });
    const session = addSession({ thread: threadId, provider: 'codex', cwd: '/a/folder' });
    const id = addTurn({ thread: threadId, session, message: message.id, state: 'running', requests: [], startedAt: 1 });
    write(threadId).set('turn', id);
    return id;
  });
  const page = app.watchView<ChatPage | null>('threads', 'chat', { threadId, limit: MESSAGE_PAGE_SIZE });

  const check = async (chatState: string, state: string) => {
    const said = { ...thread, ...created, agent: 'codex', plan: true, cwd: '/a/folder', chatState, turn: { id: turn, state } };
    expect(await page.next()).toMatchObject({ ok: true, value: { ...said, messageIds: [message.id] } });
  };
  await check('working', 'running');
  transact(() => changeTurn(turn, { state: 'failed', endedAt: 2 }));
  await check('error', 'failed');
});

it('says which folder its agent works in, which for one that is new to the thread is that of the one before', async () => {
  const threadId = threadCommands.create({ topic: 'Two agents', instructions: '' }).id;
  const app = await startApp({ systems: ['threads'] });
  const page = app.watchView<ChatPage | null>('threads', 'chat', { threadId, limit: MESSAGE_PAGE_SIZE });
  const next = async () => {
    const update = await page.next();
    return update.ok ? update.value?.cwd : update;
  };
  expect(await next()).toBeUndefined();

  transact(() => {
    write(threadId).set('agent', 'codex');
    const session = addSession({ thread: threadId, provider: 'codex', cwd: '/a/folder' });
    write(threadId).set('turn', addTurn({ thread: threadId, session, state: 'done', requests: [], endedAt: 1 }));
  });
  expect(await next()).toBe('/a/folder');
  transact(() => write(threadId).set('agent', 'claude-code'));
  expect(await next()).toBe('/a/folder');
  transact(() => addSession({ thread: threadId, provider: 'claude-code', cwd: '/another' }));
  expect(await next()).toBe('/another');
});
