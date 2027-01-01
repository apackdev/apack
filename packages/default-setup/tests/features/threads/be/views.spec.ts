// The threads views, and what a streamed reply costs them.
//
// The characters reach no view: a reply is fed to the windows as it comes and its row is written on a slower clock, so
// what is fed re-runs nothing, and a write of the row re-runs the one view that reads what the message says, its own.
// The page of the chat and that of the thread list messages by their ids and read no text, so the rest of what a window
// shows (its lists of threads, what was made in the open one) hears nothing until the turn ends.
import { describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp, type TestView } from '@apackdev/tools/testing/harness';
import { testCalls, testRootEvents } from '@apackdev/sdk/testing';
import { createReply } from '#features/agents/be/reply.ts';
import { addSession, addTurn, turnById } from '#features/agents/be/repository.ts';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { destroy, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { ChatPage, ChatStart } from '#features/threads/be/types.ts';
import type { Message } from '#features/threads/entities.ts';
import type { ArtifactRow } from '#features/threads/be/artifacts.ts';
import type { ThreadList } from '#features/threads/be/thread-list.ts';
import { artifactService } from '#features/threads/be/services/artifact.ts';

/** The connection a window asks on */
const window = { client: 'c-main' };

/** The view's results from here until one that is `null`: a thread gone */
async function untilGone(view: TestView<unknown>) {
  for (;;) {
    const update = await view.next();
    if (update.ok && update.value === null) return update;
  }
}
const thread = (topic: string) => threadCommands.create({ topic, instructions: '' }).id as IdOf;
const say = (threadId: IdOf, text: string, sender: 'user' | 'assistant' = 'user') =>
  chatCommands.addMessage({ threadId, text, sender }).id as IdOf;

describe('a streamed reply', () => {
  it('re-runs no view while it streams, and only its own message when the row is written', async () => {
    const id = thread('Streaming');
    say(id, 'Question');
    const turn = transact(() =>
      addTurn({ thread: id, session: addSession({ thread: id, provider: 'codex' }), state: 'running', requests: [] }),
    );
    const app = await startApp({ systems: ['threads'] });
    // The clocks of the reply, neither of which is to run while the views are waited for
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const reply = createReply(turnById(turn)!, () => false);
    reply.say('x', 'words');
    vi.advanceTimersByTime(300);
    vi.useRealTimers();
    const messageId = turnById(turn)!.reply!;
    const views = {
      message: app.watchView<Message | null>('threads', 'message', { id: messageId }),
      chat: app.watchView<ChatPage | null>('threads', 'chat', { threadId: id, limit: 50 }),
      detail: app.watchView('threads', 'detail', { id }),
      threads: app.watchView('threads', 'threads', { order: 'used', limit: 20 }),
      open: app.watchView('threads', 'threads', { filter: { ids: [id] } }),
      tags: app.watchView('threads', 'tags'),
      artifacts: app.watchView('threads', 'artifacts', { threadId: id }),
    };
    for (const view of Object.values(views)) await view.next();

    const fed = vi.fn();
    const stopListening = testRootEvents.onSurfaceSend(({ event }) => event.type === 'MESSAGE_TEXT_APPENDED' && fed());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    for (let ms = 0; ms < 240; ms += 40) {
      reply.say('x', 'words');
      vi.advanceTimersByTime(40);
    }
    vi.useRealTimers();
    stopListening();
    expect(fed.mock.calls.length).toBeGreaterThan(1);
    await app.settle();

    const streaming = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, view.updates.length - 1]));
    expect(streaming, 'what is fed is written nowhere').toEqual({
      message: 0,
      chat: 0,
      detail: 0,
      threads: 0,
      open: 0,
      tags: 0,
      artifacts: 0,
    });

    reply.end({ outcome: 'done' });
    await views.message.next();
    await app.settle();

    const reruns = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, view.updates.length - 1]));
    expect(reruns, 'the row reaches the one view that reads what the message says').toEqual({
      message: 1,
      chat: 0,
      detail: 0,
      threads: 0,
      open: 0,
      tags: 0,
      artifacts: 0,
    });
    const last = views.message.updates.at(-1)!;
    expect(last.ok && last.value?.text).toBe('xxxxxxx');
  });
});

describe('the threads views', () => {
  it('page the chat by its last messages, queued ones last, and say whether older ones exist', async () => {
    const id = thread('Paged');
    const ids = ['one', 'two', 'three'].map((text) => say(id, text));
    chatCommands.updateMessageState({ messageId: ids[0], updates: { status: 'queued' } });
    const app = await startApp({ systems: ['threads'] });

    const page = await app.watchView<ChatPage | null>('threads', 'chat', { threadId: id, limit: 1 }).next();
    expect(page.ok && page.value).toMatchObject({ topic: 'Paged', messageIds: [ids[2], ids[0]], hasMore: true });
    const whole = await app.watchView<ChatPage | null>('threads', 'chat', { threadId: id, limit: 50 }).next();
    expect(whole.ok && whole.value).toMatchObject({ messageIds: [ids[1], ids[2], ids[0]], hasMore: false });
  });

  it('say what was made in a thread, the latest first and without what is in it, and give one of them whole', async () => {
    const id = thread('Maker');
    const app = await startApp({ systems: ['threads'] });
    const made = app.watchView<ArtifactRow[]>('threads', 'artifacts', { threadId: id });
    expect(await made.next()).toMatchObject({ ok: true, value: [] });

    vi.useFakeTimers({ now: Date.UTC(2026, 9, 1), toFake: ['Date'] });
    const { artifactId: plan } = artifactService.create({ artifactType: 'markdown', title: 'Plan', content: '# One', threadId: id });
    const listed = await made.next();
    expect(listed.ok && listed.value).toEqual([{ id: plan, type: 'markdown', title: 'Plan' }]);
    vi.setSystemTime(Date.UTC(2026, 9, 2));
    artifactService.create({ artifactType: 'code', title: 'Script', content: 'run', color: 'blue', threadId: id });
    vi.useRealTimers();
    const both = await made.next();
    expect(both.ok && both.value.map(({ title, color }) => [title, color])).toEqual([
      ['Script', 'blue'],
      ['Plan', undefined],
    ]);

    const whole = app.watchView('threads', 'artifact', { id: plan });
    expect(await whole.next()).toMatchObject({ ok: true, value: { id: plan, title: 'Plan', content: '# One' } });
    destroy(plan);
    await untilGone(whole);
  });

  it("give a new message to the open thread's page, and end a deleted thread's page and detail with null", async () => {
    const id = thread('Doomed');
    const app = await startApp({ systems: ['threads'] });
    await app.connect();
    const chat = app.watchView<ChatPage | null>('threads', 'chat', { threadId: id, limit: 50 });
    const made = app.watchView<ArtifactRow[]>('threads', 'artifacts', { threadId: id });
    const detail = app.watchView('threads', 'detail', { id });
    await chat.next();
    await made.next();
    await detail.next();

    const list = app.watchView<ThreadList>('threads', 'threads', { limit: 10 });
    await list.next();
    testCalls().start();
    thread('Unrelated');
    await list.next();
    const ran = testCalls()
      .stop()
      .watches.map(({ label }) => label.split(' · ')[1]);
    expect(ran, 'the list has another thread').toContain('threads');
    for (const view of ['chat', 'artifacts', 'detail']) expect(ran, `another thread is nothing to ${view}`).not.toContain(view);

    transact(() => artifactService.create({ artifactType: 'markdown', title: 'Tasks', content: '', threadId: id }));
    expect(await made.next()).toMatchObject({ ok: true, value: [{ title: 'Tasks' }] });

    const message = say(id, 'Hello');
    expect(await chat.next()).toMatchObject({ ok: true, value: { messageIds: [message] } });

    expect(await app.ask('threads', 'delete', { ids: [id] }, window)).toMatchObject({ ok: true });
    for (const view of [chat, detail]) await untilGone(view as TestView<unknown>);
  });
});

describe('what a window asks the threads system', () => {
  async function connected(): Promise<TestApp> {
    const app = await startApp({ systems: ['threads'] });
    await app.connect();
    return app;
  }

  it('answers what its chat starts from: the thread to open, the settings', async () => {
    const [visited, last] = [thread('Visited last'), thread('Made last')];
    update(last, { timestamp: Date.now() - 1000 });
    threadCommands.markAsVisited(visited);
    const app = await connected();

    const started = await app.ask('threads', 'GET_CHAT_START', {}, window);
    if (!started.ok) throw new Error(started.failure.message);
    const data = started.value as ChatStart;
    expect(data.currentThreadId).toBe(visited);
    expect(data.settings).toHaveProperty('chat');
  });
});
