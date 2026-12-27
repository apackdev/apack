// What the threads' views cost, at two sizes of one fixture: work that stays the same as the data grows, held by
// crossings to elmdb (`testCalls`) and by what a view re-runs on. docs/archive/references/evidence/ears-query-efficiency.md has
// the readings before and after.
import { describe, expect, it, vi } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { startApp } from '@apackdev/tools/testing/harness';
import { testCalls } from '@apackdev/sdk/testing';
import { measureStorage, withQueryResults } from '../../../storage-work.ts';
import { chatCommands, threadCommands, chatQueries, threadQueries } from '#features/threads/be/repository/index.ts';
import { listArtifacts } from '#features/threads/be/artifacts.ts';
import { chatPage } from '#features/threads/be/chat-page.ts';
import { searchThreads } from '#features/threads/be/find.ts';
import { chatService } from '#features/threads/be/services/chat.ts';
import { listThreads } from '#features/threads/be/thread-list.ts';
import { query, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { Message } from '#features/threads/entities.ts';

const SIZES = [1, 2] as const;
const PAGE_SIZE = 50;
const TOOL_OUTPUT_BYTES = 4096;
const toolOutput = (path: string) => path.padEnd(TOOL_OUTPUT_BYTES, 'x');

function seedMessage(threadId: IdOf, text: string, sender: 'user' | 'assistant' | 'marker', status?: 'queued') {
  const { id, timestamp } = chatCommands.addMessage({ threadId, text, sender, status });
  return { id, text, sender, status, timestamp };
}

const say = (threadId: IdOf, text: string) => seedMessage(threadId, text, 'user').id;
const messageFields = ({ id, text, sender, status, timestamp }: Partial<Message>) => ({ id, text, sender, status, timestamp });

/** The visible IDs come from the writes, independent of both the page query and the transcript reader. */
function expectedPage(messages: ReturnType<typeof seedMessage>[], limit = PAGE_SIZE) {
  const history = messages.filter((m) => m.status !== 'queued');
  const queued = messages.filter((m) => m.status === 'queued');
  return { messageIds: [...history.slice(-limit), ...queued].map((m) => m.id), hasMore: history.length > limit };
}

/**
 * `40 × size` threads, the first holding `300 × size` messages, every 10th mentioning a deploy, then five markers and
 * three queued messages; the second a parent of the third, the last archived
 */
function populate(size: number) {
  return transact(() => {
    // Distinct timestamps make newest-first list and search results independent of clock resolution and ID ties.
    const now = Date.now();
    const threads = Array.from({ length: 40 * size }, (_, i) => {
      const topic = `Thread ${i}`;
      const { id } = threadCommands.create({ topic, instructions: '' });
      update(id, { timestamp: now - (40 * size - i) });
      return { id, topic };
    });
    const big = threads[0]!.id;
    const messages = Array.from({ length: 300 * size }, (_, m) => {
      const text = m % 10 === 0 ? `the deploy ${m} went out` : `message ${m}`;
      const message = seedMessage(big, text, m % 2 || m % 20 === 10 ? 'assistant' : 'user');
      message.timestamp = now - (300 * size - m) * 3_600_000;
      update(message.id, { timestamp: message.timestamp });
      return message;
    });
    for (let k = 0; k < 5; k++) messages.push(seedMessage(big, 'deploy summary', 'marker'));
    for (let q = 1; q <= 3; q++) messages.push(seedMessage(big, `queued ${q}`, 'user', 'queued'));
    const other = threads[1]!;
    const recent = seedMessage(other.id, 'the deploy 999 went out', 'assistant');
    recent.timestamp = now - 3_600_000;
    update(recent.id, { timestamp: recent.timestamp });
    for (const { id } of threads.slice(2)) say(id, 'hello');
    threadCommands.setParent(threads[1]!.id, [threads[2]!.id]);
    threadCommands.update(threads.at(-1)!.id, { archived: true });
    const listed = threads
      .slice(0, -1)
      .map((thread, i) => ({
        ...thread,
        parentId: i === 2 ? threads[1]!.id : undefined,
      }))
      .reverse();
    return { big, messages, listed, other, recent };
  });
}

/** A read's answer and how many reads of elmdb it made */
function counted<T>(read: () => T) {
  const {
    answer,
    work,
    report: { totals },
    queries,
  } = measureStorage(read);
  expect(totals.unit.calls + totals.write.calls, 'a direct query opened a write unit').toBe(0);
  expect(work.readCalls).toBeGreaterThan(0);
  return { answer, reads: work.readCalls, work, queries };
}

/** Track the messages that reads answer before the page is cut from them. It is made of their ids, and reads nothing they say. */
function measuredPage(id: IdOf, messages: ReturnType<typeof seedMessage>[]) {
  const seeded = new Set<string>(messages.map((message) => message.id));
  let messageRows = 0;
  const page = withQueryResults(
    {
      rows(rows, fields) {
        for (const row of rows) {
          if (!seeded.has(row.id)) continue;
          expect(fields, 'page projection').toEqual([]);
          messageRows++;
        }
      },
    },
    () => counted(() => chatPage(id, PAGE_SIZE)),
  );
  const visibleIds = page.answer?.messageIds.length ?? 0;
  const queued = messages.filter((m) => m.status === 'queued').length;
  expect(messageRows).toBeGreaterThanOrEqual(visibleIds);
  expect(messageRows).toBeLessThanOrEqual(queued <= 3 ? 54 : 54 + 108);
  // The rows that each query has the database go through, asked now that nothing is counted
  const scanned = page.queries.reduce((sum, explain) => sum + explain().rowsScanned, 0);
  // No more than it answers, however long the thread: a page that no index leads to is looked for among all messages
  expect(scanned, `scanned for ${messages.length} messages`).toBeLessThanOrEqual(messageRows);
  return page;
}

/** A message with `tools` tool entries on its activity block, as a streamed turn leaves one */
function withToolActivity(threadId: IdOf, tools: number, ordinal = 0) {
  const { id } = chatCommands.addMessage({
    threadId,
    text: 'working',
    sender: 'assistant',
    blocks: [{ type: 'tool-activity', props: { state: 'done' } }],
  });
  const blockId = query.ids(id).outEdges('has_block', 'Block')[0]!.targetId;
  // The same external tool ID may occur in different blocks. Make an incorrect join visible.
  const entries = Array.from({ length: tools }, (_, tool) => {
    const summary = `message-${ordinal}/file-${tool}.ts`;
    return {
      id: `tool-${tool}`,
      tool: 'Read',
      summary,
      status: 'ok' as const,
      outputSummary: `${toolOutput(summary).slice(0, 117)}…`,
    };
  });
  for (const entry of entries) {
    const output = toolOutput(entry.summary);
    chatCommands.writeToolEntry({ blockId, entry: { ...entry, details: { output } } });
  }
  const props = { state: 'done', ...(tools > 0 && { blockId, entries }) };
  return { id, text: 'working', sender: 'assistant', blocks: [{ id: blockId, type: 'tool-activity', props }] };
}

describe('what reading one message costs as its blocks grow', () => {
  /**
   * **A message's own read must not grow with what its blocks hold.**
   *
   * A block is a row and its growing parts are rows under it, which is what made a streamed turn write what
   * it keeps. A read assembles them — so this is the direction that bought it, and the one nothing was
   * watching: `messageById` is on the hot path, every message in an opened thread runs it, and tool entries
   * are the part of a turn that there are most of.
   */
  it('reads a message in the same crossings however many entries it holds', async () => {
    const threadId = threadCommands.create({ topic: 'Turn', instructions: '' }).id as IdOf;
    const sizes = [0, 5, 40] as const;
    const messages = sizes.map((tools) => withToolActivity(threadId, tools));
    await startApp({ systems: ['threads'] });

    const reads = messages.map((message, at) => {
      const read = counted(() => chatQueries.messageById(message.id));
      expect(read.answer).toMatchObject(message);
      if (!sizes[at]) expect(read.answer?.blocks?.[0]?.props.entries ?? []).toEqual([]);
      return read.reads;
    });

    // **Constant in what the blocks hold, which is the property.** `query.ids` and `outEdges` both take the
    // whole set, so a message costs two edge walks and two row reads whatever its blocks hold. Asking per
    // child made it `5 + entries` — 45 crossings for one message of forty tools, on the read every message
    // in an opened thread runs.
    //
    // Five and forty entries must cost the same; none costs one less, there being no child row to read, and
    // that is a difference between having children and not rather than growth with the data
    const [none, few, many] = reads as [number, number, number];
    expect(many, `the crossings grew with the entries: ${reads.join(', ')}`).toBe(few);
    expect(none).toBeLessThanOrEqual(few);
  });

  it('reads a thread of messages in the same crossings however many it holds', async () => {
    const seed = (size: number) => {
      const { id } = threadCommands.create({ topic: `Thread of ${size}`, instructions: '' });
      const expected = Array.from({ length: size }, (_, i) => withToolActivity(id, 2, i));
      return { id, expected };
    };
    const small = seed(10);
    const large = seed(40);
    await startApp({ systems: ['threads'] });

    const read = ({ id, expected }: ReturnType<typeof seed>) => {
      const { answer, reads, work } = counted(() => threadQueries.messages(id));
      expect(answer).toMatchObject(expected);
      for (const [index, message] of expected.entries()) {
        const props = answer[index]?.blocks?.[0]?.props;
        expect(props).not.toHaveProperty('entryDetails');
        expect(props?.entries).toEqual(message.blocks[0]!.props.entries);
      }
      // A reader can fetch and discard details. Even one full output per message is too much.
      expect(work.answerBytes).toBeLessThan(expected.length * TOOL_OUTPUT_BYTES);
      return reads;
    };

    const ten = read(small);
    expect(ten).toBeLessThanOrEqual(7);
    expect(read(large)).toBeLessThanOrEqual(ten);
  });

  it('reads only summaries before and after folding 60 tool outputs into a block', async () => {
    const threadId = threadCommands.create({ topic: 'Turn', instructions: '' }).id;
    const message = withToolActivity(threadId, 60);
    const blockId = message.blocks[0]!.id;
    const entries = message.blocks[0]!.props.entries!;
    const details = Object.fromEntries(entries.map((e) => [e.id, { output: toolOutput(e.summary) }]));
    await startApp({ systems: ['threads'] });

    // A small display value can hide a large database read. Charge the message alone, then
    // verify independently that the full output remains available to the hover.
    const read = (name: string) => {
      const result = counted(() => chatQueries.messageById(message.id));
      // A read that fetches every detail to answer the summaries exceeds this
      expect(result.work.answerBytes, name).toBeLessThan(entries.length * TOOL_OUTPUT_BYTES);
      expect(result.answer).toMatchObject(message);
      expect(result.answer?.blocks?.[0]?.props.entries).toEqual(entries);
      expect(chatQueries.entryDetails(blockId)).toEqual(details);
      return result.reads;
    };
    const live = read('direct.live-60');
    chatCommands.compactMessageBlock({ blockId });
    expect(query.ids(blockId).outEdges('has_entry', 'ToolEntry')).toEqual([]);
    expect(read('direct.folded-60')).toBeLessThan(live);
  });
});

describe('what a view costs as the data grows', () => {
  for (const size of SIZES) {
    it(`reads as much at ×${size}: the chat page, the lists, the searches`, async () => {
      const { big, messages, listed, other, recent } = populate(size);
      await startApp({ systems: ['threads'] });

      const page = measuredPage(big, messages);
      expect(page.answer).toMatchObject({ id: big, topic: 'Thread 0', ...expectedPage(messages) });
      // The thread, its last messages, and those that wait: an order by place has these at its other end, with all of the
      // thread between them
      expect(page.reads).toBe(3);

      const roots = counted(() => listThreads({ filter: { archived: false, isRoot: true }, order: 'created', limit: 20 }));
      const withoutParent = listed.filter(({ parentId }) => parentId === undefined);
      expect(roots.answer.threads.map(({ id }) => id)).toEqual(withoutParent.slice(0, 20).map(({ id }) => id));
      expect(roots.answer.total).toBe(withoutParent.length);
      expect(roots.reads).toBe(1);

      const search = counted(() => chatQueries.searchMessages('deploy'));
      const deploys = messages.filter((m) => m.sender !== 'marker' && m.text.includes('deploy'));
      const hit = (m: typeof recent, threadId: IdOf, topic: string) => ({
        messageId: m.id,
        threadId,
        topic,
        sender: m.sender,
        timestamp: m.timestamp,
        snippet: m.text,
        marks: [[4, 10]],
        clippedStart: false,
        clippedEnd: false,
      });
      expect(search.answer).toMatchObject([
        hit(recent, other.id, other.topic),
        ...deploys
          .slice(-19)
          .reverse()
          .map((m) => hit(m, big, 'Thread 0')),
      ]);
      expect(search.reads, 'all the matches, the text of those that are shown, and the names of their threads').toBe(3);
      const everywhere = counted(() => searchThreads({ text: 'deploy', limit: 20 }));
      expect(everywhere.answer).toHaveLength(20);
      expect(everywhere.reads, 'and the threads, whose names have it in none').toBe(4);

      // Both transcript callers share a reader, so compare each with the seeded messages, including markers.
      const transcript = counted(() => threadQueries.messages(big));
      const message = counted(() => chatQueries.messageById(messages[0]!.id));
      const made = counted(() => listArtifacts(big));
      const start = counted(() => chatQueries.chatStart());
      expect(transcript.answer.map(messageFields)).toEqual(messages);
      expect(message.answer && messageFields(message.answer)).toEqual(messages[0]);
      expect(made.answer).toEqual([]);
      expect(start.answer).toMatchObject({ currentThreadId: listed[0]!.id });
      expect(start.reads).toBeLessThanOrEqual(2);
      expect(transcript.reads).toBeLessThanOrEqual(3);
      expect(message.reads).toBeLessThanOrEqual(3);
      expect(made.reads).toBeLessThanOrEqual(2);
    });
  }

  it('pages the last 50 nonqueued messages and the entire queue across the first lookahead boundary', async () => {
    const { id } = threadCommands.create({ topic: 'Queue', instructions: '' });
    const historySize = 120;
    const messages = transact(() => Array.from({ length: historySize }, (_, i) => seedMessage(id, `message ${i}`, 'user')));
    await startApp({ systems: ['threads'] });
    let queued = 0;
    for (const size of [0, 3, 4, 55]) {
      transact(() => {
        while (queued < size) messages.push(seedMessage(id, `queued ${++queued}`, 'user', 'queued'));
      });
      const page = measuredPage(id, messages);
      expect(page.answer, `${size} queued`).toMatchObject({ id, ...expectedPage(messages) });
      expect(page.reads).toBeLessThanOrEqual(3);
    }
    expect(chatPage(id, historySize), 'queued IDs alone do not set hasMore').toMatchObject(expectedPage(messages, historySize));
  });

  it.each([1, 50])('pages %i messages and all that wait, and those of them that are cancelled as said', async (limit) => {
    await startApp({ systems: ['threads'] });
    const { id } = threadCommands.create({ topic: 'Queue', instructions: '' });
    const messages = [seedMessage(id, 'asked', 'user'), seedMessage(id, 'answered', 'assistant')];
    for (let q = 1; q <= limit + 5; q++) messages.push(seedMessage(id, `queued ${q}`, 'user', 'queued'));
    expect(chatPage(id, limit)).toMatchObject(expectedPage(messages, limit));

    for (const message of messages.slice(3)) {
      chatCommands.updateMessageState({ messageId: message.id, updates: { status: 'cancelled' } });
      message.status = undefined;
    }
    const page = expectedPage(messages, limit);
    expect(page).toMatchObject({ hasMore: true, messageIds: { length: limit + 1 } });
    expect(chatPage(id, limit)).toMatchObject(page);
    expect(chatPage(id, limit + 6), 'all but the one that waits').toMatchObject({ ...expectedPage(messages, limit + 6), hasMore: false });
  });

  it('pages a thread shorter than its limit whole, an empty one empty, and keeps the queued last after a bulk add', async () => {
    await startApp({ systems: ['threads'] });
    const empty = threadCommands.create({ topic: 'Empty', instructions: '' }).id as IdOf;
    expect(chatPage(empty, 50)).toMatchObject({ messageIds: [], hasMore: false });

    const short = threadCommands.create({ topic: 'Short', instructions: '' }).id as IdOf;
    const first = say(short, 'one');
    const waiting = seedMessage(short, 'waiting', 'user', 'queued').id;
    // More than a page of two reads back from the end, so a queued message left behind them would be missed
    const imported = Array.from({ length: 8 }, (_, i) => ({ text: `imported ${i}`, sender: 'user' as const }));
    chatService.addMessagesToThread({ threadId: short, messages: imported });
    // The bulk command returns no IDs. Resolve the unique texts without relying on the page's order.
    const byText = new Map(
      query
        .of('Message')
        .all(['text'])
        .map((m) => [m.text, m.id]),
    );
    const importedIds = imported.map((m) => byText.get(m.text));
    expect(chatPage(short, PAGE_SIZE)).toMatchObject({
      messageIds: [first, ...importedIds, waiting],
      hasMore: false,
    });
    expect(chatPage(short, 2), 'the last two others, then the queued one, after the bulk add').toMatchObject({
      messageIds: [...importedIds.slice(-2), waiting],
      hasMore: true,
    });
  });

  it('keeps messages that wait last, in the order they were queued, whatever is added after them, and those of no other thread', async () => {
    await startApp({ systems: ['threads'] });
    const thread = threadCommands.create({ topic: 'Queue', instructions: '' }).id as IdOf;
    const other = threadCommands.create({ topic: 'Other', instructions: '' }).id as IdOf;
    const order = (id: IdOf) => chatPage(id, PAGE_SIZE)?.messageIds;
    const queue = (id: IdOf, text: string) => seedMessage(id, text, 'user', 'queued').id;

    const early = queue(thread, 'early');
    const rest = Array.from({ length: 30 }, (_, i) => say(thread, `message ${i}`));
    const [first, second] = [queue(thread, 'first'), queue(thread, 'second')];
    say(other, 'here already');
    queue(other, 'elsewhere');
    const otherBefore = order(other);
    const reply = chatCommands.addMessage({ threadId: thread, text: 'reply', sender: 'assistant' }).id as IdOf;
    expect(order(thread)).toEqual([...rest, reply, early, first, second]);
    expect(order(other)).toEqual(otherBefore);

    const marker = chatCommands.createMarkerMessage({ threadId: thread, text: 'summary' }).id;
    expect(order(thread)?.slice(-4)).toEqual([marker, early, first, second]);
  });

  it('runs the chat page again for a change on the page, not for one to a message before it', async () => {
    const { big, messages } = populate(1);
    const app = await startApp({ systems: ['threads'] });
    using watched = vi.spyOn(boundEars(), 'watch');
    const chat = app.watchView<{ messageIds: string[] } | null>('threads', 'chat', { threadId: big, limit: PAGE_SIZE });
    expect(await chat.next()).toMatchObject({ ok: true, value: expectedPage(messages) });
    const waits = messages.findLast((m) => m.status === 'queued')!;
    testCalls().start();
    const runs = () => testCalls().report().totals.watchRuns.calls;
    transact(() => chatCommands.updateMessageState({ messageId: messages[0]!.id, updates: { status: 'cancelled' } }));
    await watched.mock.results[0]!.value.caughtUp();
    expect(runs(), 'the first message is far before the page, which reads none of it').toBe(0);
    transact(() => chatCommands.updateMessageState({ messageId: waits.id, updates: { status: 'cancelled' } }));
    expect(await chat.next()).toMatchObject({
      ok: true,
      value: expectedPage([...messages.filter((m) => m.id !== waits.id), { ...waits, status: undefined }]),
    });
    expect(runs()).toBe(1);
  });
});
