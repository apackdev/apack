// The threads views, and what a streamed reply costs them.
//
// **The characters do not reach a view at all** (G1): a reply streams to the windows as a feed and the row is written
// on a slower clock, so a flush re-runs nothing and a durable write re-runs the one view that reads the message's
// content — its own. The chat page and the detail page list messages by id and read no message's text, so the rest of
// what a window shows (its lists of threads, what was made in the open one) hears nothing until the turn ends.
import { describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp, type TestView } from '@apackdev/testing/harness';
import { testCalls } from '@apackdev/sdk/testing';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { ChatPage, ChatStart } from '#features/threads/be/types.ts';
import type { Message } from '#features/threads/entities.ts';
import type { ArtifactRow } from '#features/threads/be/artifacts.ts';
import { chatService } from '#features/threads/be/services/chat.ts';
import { artifactService } from '#features/threads/be/services/artifact.ts';
import { createStreamWriter } from '../../../../src/content/actions/claude-code/_helpers/stream-writer.ts';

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
  /**
   * **This case used to read "once per flush", and that was the defect** (G1). The flush rate was the write rate, so
   * the engine stored the whole accumulated message every 80 ms — `flushes x final size / 2`, 15 MB for a 40 KB reply
   * over a minute. The flushes now carry the characters to the windows and touch no row, which is what this asserts:
   * sixteen of them re-run nothing at all.
   */
  it('re-runs no view while it streams, and only its own message when the row is written', async () => {
    const id = thread('Streaming');
    say(id, 'Question');
    const reply = say(id, '', 'assistant');
    const app = await startApp({ systems: ['threads'] });
    const views = {
      message: app.watchView<Message | null>('threads', 'message', { id: reply }),
      chat: app.watchView<ChatPage | null>('threads', 'chat', { threadId: id, limit: 50 }),
      detail: app.watchView('threads', 'detail', { id }),
      threads: app.watchView('threads', 'threads', { order: 'used', limit: 20 }),
      open: app.watchView('threads', 'threads', { filter: { ids: [id] } }),
      tags: app.watchView('threads', 'tags'),
      artifacts: app.watchView('threads', 'artifacts', { threadId: id }),
    };
    for (const view of Object.values(views)) await view.next();

    // A durable clock long enough that no tick lands inside the loop: what is under test is that the characters
    // themselves write nothing, so the row must be written by `finalize` alone
    const writer = createStreamWriter({ chat: chatService } as never, reply, { intervalMs: 80, durableMs: 600_000 });
    const FLUSHES = 16;
    for (let flush = 0; flush < FLUSHES; flush++) writer.pushImmediate('x');
    await app.settle();

    const streaming = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, view.updates.length - 1]));
    expect(streaming, 'a flush carries characters, not a row').toEqual({
      message: 0,
      chat: 0,
      detail: 0,
      threads: 0,
      open: 0,
      tags: 0,
      artifacts: 0,
    });

    writer.finalize();
    await views.message.next();
    await app.settle();

    const reruns = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, view.updates.length - 1]));
    expect(reruns, 'the row reaches the one view that reads a message s content').toEqual({
      message: 1,
      chat: 0,
      detail: 0,
      threads: 0,
      open: 0,
      tags: 0,
      artifacts: 0,
    });
    const last = views.message.updates.at(-1)!;
    expect(last.ok && last.value?.text).toBe('x'.repeat(FLUSHES));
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
    write(plan).destroy();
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

    testCalls().start();
    thread('Unrelated');
    transact(() => artifactService.create({ artifactType: 'markdown', title: 'Tasks', content: '', threadId: id }));
    expect(await made.next()).toMatchObject({ ok: true, value: [{ title: 'Tasks' }] });
    const { watches } = testCalls().stop();
    expect(watches.length).toBeGreaterThan(0);
    expect(
      watches.reduce((sum, watch) => sum + watch.skipped, 0),
      'the unrelated thread does not queue these views',
    ).toBe(0);

    const message = say(id, 'Hello');
    expect(await chat.next()).toMatchObject({ ok: true, value: { messageIds: [message] } });

    expect(await app.ask('threads', { type: 'delete', ids: [id] }, window)).toMatchObject({ ok: true });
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
    write(last).set('timestamp', Date.now() - 1000);
    threadCommands.markAsVisited(visited);
    const app = await connected();

    const started = await app.ask('threads', { type: 'GET_CHAT_START' }, window);
    if (!started.ok) throw new Error(started.failure.message);
    const data = started.value as ChatStart;
    expect(data.currentThreadId).toBe(visited);
    expect(data.settings).toHaveProperty('chat');
  });
});
