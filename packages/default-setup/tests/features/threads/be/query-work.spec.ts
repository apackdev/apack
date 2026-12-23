// What the threads and notes views cost, at two sizes of one fixture: work that stays the same as the data grows, held by
// crossings to elmdb (`testCalls`) and by what a view re-runs on. docs/archive/references/evidence/ears-query-efficiency.md has
// the readings before and after.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { testCalls } from '@apackdev/sdk/testing';
import { measureStorage, withQueryResults } from '../../../storage-work.ts';
import { repository } from '#generated/repository.ts';
import { chatService } from '#features/threads/be/services/chat.ts';
import { listThreads } from '#features/threads/be/thread-list.ts';
import { EARS, query, transact, write } from '#generated/ears.ts';
import type { MessageEntity, NoteSummary } from '#generated/types.ts';

const SIZES = [1, 2] as const;
const PAGE_SIZE = 50;
const TOOL_OUTPUT_BYTES = 4096;
const toolOutput = (path: string) => path.padEnd(TOOL_OUTPUT_BYTES, 'x');

function seedMessage(threadId: EARS.EntityId, text: string, sender: 'user' | 'assistant' | 'marker', status?: 'queued') {
  const { id, timestamp } = repository.chatCommands.addMessage({ threadId, text, sender, skipRelink: true });
  if (status) repository.chatCommands.updateMessageState({ messageId: id, updates: { status } });
  return { id, text, sender, status, timestamp };
}

const say = (threadId: EARS.EntityId, text: string) => seedMessage(threadId, text, 'user').id;
const messageFields = ({ id, text, sender, status, timestamp }: Partial<MessageEntity>) => ({ id, text, sender, status, timestamp });

/** The visible IDs come from the writes, independent of both the page query and the transcript reader. */
function expectedPage(messages: ReturnType<typeof seedMessage>[], limit = PAGE_SIZE) {
  const history = messages.filter((m) => m.status !== 'queued');
  const queued = messages.filter((m) => m.status === 'queued');
  return { messageIds: [...history.slice(-limit), ...queued].map((m) => m.id), hasMore: history.length > limit };
}

/**
 * `40 × size` threads, the first holding `300 × size` messages, every 10th mentioning a deploy, then five markers and
 * three queued messages; the second a parent of the third, the last archived; and `60 × size` notes, the first holding
 * the second
 */
function populate(size: number) {
  return transact(() => {
    // Distinct timestamps make newest-first list and search results independent of clock resolution and ID ties.
    const now = Date.now();
    const threads = Array.from({ length: 40 * size }, (_, i) => {
      const topic = `Thread ${i}`;
      const { id } = repository.threadCommands.create({ topic, instructions: '' });
      write(id).set('timestamp', now - (40 * size - i));
      return { id, topic };
    });
    const big = threads[0]!.id;
    const messages = Array.from({ length: 300 * size }, (_, m) => {
      const text = m % 10 === 0 ? `the deploy ${m} went out` : `message ${m}`;
      const message = seedMessage(big, text, m % 2 || m % 20 === 10 ? 'assistant' : 'user');
      message.timestamp = now - (300 * size - m) * 3_600_000;
      write(message.id).set('timestamp', message.timestamp);
      return message;
    });
    for (let k = 0; k < 5; k++) messages.push(seedMessage(big, 'deploy summary', 'marker'));
    for (let q = 1; q <= 3; q++) messages.push(seedMessage(big, `queued ${q}`, 'user', 'queued'));
    const other = threads[1]!;
    const recent = seedMessage(other.id, 'the deploy 999 went out', 'assistant');
    recent.timestamp = now - 3_600_000;
    write(recent.id).set('timestamp', recent.timestamp);
    for (const { id } of threads.slice(2)) say(id, 'hello');
    repository.threadCommands.setParent(threads[1]!.id, [threads[2]!.id]);
    repository.threadCommands.update(threads.at(-1)!.id, { archived: true });
    const first = repository.noteCommands.create({ title: 'Note 0', content: 'body 0' }).id;
    const matchingNotes: Pick<NoteSummary, 'id' | 'title' | 'parentId' | 'childCount'>[] = [];
    for (let n = 1; n < 60 * size; n++) {
      const note = { title: `Note ${n}`, content: `body ${n}` };
      const parentId = n === 1 ? first : n === 2 ? matchingNotes[0]!.id : null;
      const { id } = repository.noteCommands.create(parentId ? { ...note, parentId } : note);
      if (note.title.startsWith('Note 1')) matchingNotes.push({ id, title: note.title, parentId, childCount: n === 1 ? 1 : 0 });
    }
    const listed = threads
      .slice(0, -1)
      .map((thread, i) => ({
        ...thread,
        parentId: i === 2 ? threads[1]!.id : undefined,
      }))
      .reverse();
    return { big, messages, listed, matchingNotes, other, recent };
  });
}

/** A read's answer and how many reads of elmdb it made */
function counted<T>(read: () => T) {
  const {
    answer,
    work,
    report: { totals },
  } = measureStorage(read);
  expect(totals.unit.calls + totals.write.calls, 'a direct query opened a write unit').toBe(0);
  expect(work.readCalls).toBeGreaterThan(0);
  return { answer, reads: work.readCalls, work };
}

/** Track returned message rows before slicing, including the repeated prefix on a retry. */
function measuredPage(id: EARS.EntityId, messages: ReturnType<typeof seedMessage>[]) {
  const seeded = new Set<string>(messages.map((message) => message.id));
  let messageRows = 0;
  let selectedFields = 0;
  const page = withQueryResults(
    {
      rows(rows, fields) {
        for (const row of rows) {
          if (!seeded.has(row.id)) continue;
          expect(fields, 'page projection').toEqual(['status']);
          messageRows++;
          selectedFields += fields!.length;
        }
      },
    },
    () => counted(() => repository.chatQueries.chatPage(id, PAGE_SIZE)),
  );
  const visibleIds = page.answer?.messageIds.length ?? 0;
  const queued = messages.filter((m) => m.status === 'queued').length;
  expect(messageRows).toBeGreaterThanOrEqual(visibleIds);
  expect(messageRows).toBeLessThanOrEqual(queued <= 3 ? 54 : 54 + 108);
  const work = { ...page.work, messageRows, selectedFields, visibleIds, overfetch: messageRows - visibleIds };
  return { ...page, work };
}

/** A message with `tools` tool entries on its activity block, as a streamed turn leaves one */
function withToolActivity(threadId: EARS.EntityId, tools: number, ordinal = 0) {
  const { id } = repository.chatCommands.addMessage({
    threadId,
    text: 'working',
    sender: 'assistant',
    skipRelink: true,
    blocks: [{ type: 'tool-activity', props: { state: 'done' } }],
  });
  const blockId = query.ids(id).outEdges(EARS.RelKind.HAS_BLOCK, EARS.Entity.Block)[0]!.target;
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
    repository.chatCommands.writeToolEntry({ blockId, entry: { ...entry, details: { output } } });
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
    const threadId = repository.threadCommands.create({ topic: 'Turn', instructions: '' }).id as EARS.EntityId;
    const sizes = [0, 5, 40] as const;
    const messages = sizes.map((tools) => withToolActivity(threadId, tools));
    await startApp({ systems: ['threads'] });

    const reads = messages.map((message, at) => {
      const read = counted(() => repository.chatQueries.messageById(message.id));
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
      const { id } = repository.threadCommands.create({ topic: `Thread of ${size}`, instructions: '' });
      const expected = Array.from({ length: size }, (_, i) => withToolActivity(id, 2, i));
      return { id, expected };
    };
    const small = seed(10);
    const large = seed(40);
    await startApp({ systems: ['threads'] });

    // Measure both callers on populated blocks. An aggregate that fetches each block again
    // returns the same messages and looks cheap on the plain transcript fixture.
    const read = ({ id, expected }: ReturnType<typeof seed>) => {
      const transcript = counted(() => repository.threadQueries.messages(id));
      const aggregate = counted(() => repository.chatQueries.threadData(id)?.messages);
      for (const [kind, result] of [
        ['blocks', transcript],
        ['data-blocks', aggregate],
      ] as const) {
        const name = `direct.${kind}-${expected.length}`;
        expect(result.answer, name).toMatchObject(expected);
        for (const [index, message] of expected.entries()) {
          const props = result.answer?.[index]?.blocks?.[0]?.props;
          expect(props, name).not.toHaveProperty('entryDetails');
          expect(props?.entries, name).toEqual(message.blocks[0]!.props.entries);
        }
        // A reader can fetch and discard details. Even one full output per message is too much.
        expect(result.work.readResponseBytes, name).toBeLessThan(expected.length * TOOL_OUTPUT_BYTES);
      }
      return { transcript: transcript.reads, aggregate: aggregate.reads };
    };

    const ten = read(small);
    const forty = read(large);
    // Seven reads for the transcript, plus the thread header and artifacts for the aggregate.
    expect(ten.transcript).toBeLessThanOrEqual(7);
    expect(ten.aggregate).toBeLessThanOrEqual(9);
    expect(forty.transcript).toBeLessThanOrEqual(ten.transcript);
    expect(forty.aggregate).toBeLessThanOrEqual(ten.aggregate);
  });

  it('reads only summaries before and after folding 60 tool outputs into a block', async () => {
    const threadId = repository.threadCommands.create({ topic: 'Turn', instructions: '' }).id;
    const message = withToolActivity(threadId, 60);
    const blockId = message.blocks[0]!.id;
    const entries = message.blocks[0]!.props.entries!;
    const details = Object.fromEntries(entries.map((e) => [e.id, { output: toolOutput(e.summary) }]));
    await startApp({ systems: ['threads'] });

    // A small display value can hide a large database read. Charge the message alone, then
    // verify independently that the full output remains available to the hover.
    const read = (name: string) => {
      const result = counted(() => repository.chatQueries.messageById(message.id));
      // A read that fetches every detail to answer the summaries exceeds this
      expect(result.work.readResponseBytes, name).toBeLessThan(entries.length * TOOL_OUTPUT_BYTES);
      expect(result.answer).toMatchObject(message);
      expect(result.answer?.blocks?.[0]?.props.entries).toEqual(entries);
      expect(repository.chatQueries.entryDetails(blockId)).toEqual(details);
      return result.reads;
    };
    const live = read('direct.live-60');
    repository.chatCommands.compactMessageBlock({ blockId });
    expect(query.ids(blockId).outEdges(EARS.RelKind.HAS_ENTRY, EARS.Entity.ToolEntry)).toEqual([]);
    expect(read('direct.folded-60')).toBeLessThan(live);
  });
});

describe('what a view costs as the data grows', () => {
  for (const size of SIZES) {
    it(`reads as much at ×${size}: the chat page, the list, both searches`, async () => {
      const { big, messages, listed, matchingNotes, other, recent } = populate(size);
      await startApp({ systems: ['threads', 'notes'] });

      const page = measuredPage(big, messages);
      expect(page.answer).toMatchObject({ id: big, topic: 'Thread 0', ...expectedPage(messages) });
      expect(page.reads).toBe(2);

      const list = counted(() => repository.threadQueries.listed());
      expect(list.answer.map(({ id, topic, parentId }) => ({ id, topic, parentId }))).toEqual(listed);
      expect(list.reads, 'every parent in one read, not one a thread').toBe(2);

      const roots = counted(() => listThreads({ filter: { archived: false, isRoot: true }, order: 'created', limit: 20 }));
      const withoutParent = listed.filter(({ parentId }) => parentId === undefined);
      expect(roots.answer.threads.map(({ id }) => id)).toEqual(withoutParent.slice(0, 20).map(({ id }) => id));
      expect(roots.answer.total).toBe(withoutParent.length);
      expect(roots.reads).toBe(1);

      const search = counted(() => repository.chatQueries.searchMessages('deploy'));
      const deploys = messages.filter((m) => m.sender !== 'marker' && m.text.includes('deploy'));
      const hit = (m: typeof recent, threadId: EARS.EntityId, topic: string) => ({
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
      expect(search.reads, 'the matches, asked again once for the markers, then threads and topics').toBe(4);

      const notes = counted(() => repository.noteQueries.search('note 1'));
      // Note search specifies membership but no ordering.
      const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);
      expect(notes.answer.toSorted(byTitle)).toMatchObject(matchingNotes.toSorted(byTitle));
      expect(notes.reads, 'the notes, then parents and children for the matches in a read each').toBe(3);

      // Both transcript callers share a reader, so compare each with the seeded messages, including markers.
      const transcript = counted(() => repository.threadQueries.messages(big));
      const data = counted(() => repository.chatQueries.threadData(big));
      const message = counted(() => repository.chatQueries.messageById(messages[0]!.id));
      const tab = counted(() => repository.chatQueries.tab(big));
      const start = counted(() => repository.chatQueries.chatStart());
      expect(transcript.answer.map(messageFields)).toEqual(messages);
      expect(data.answer).toMatchObject({ id: big, topic: 'Thread 0', artifacts: [] });
      expect(data.answer?.messages?.map(messageFields)).toEqual(messages);
      expect(message.answer && messageFields(message.answer)).toEqual(messages[0]);
      expect(tab.answer).toEqual({ topic: 'Thread 0', artifacts: [] });
      const newest = listed[0]!;
      expect(start.answer).toMatchObject({ currentThreadId: newest.id, tabs: [{ id: newest.id, label: newest.topic }] });
      expect(start.reads).toBeLessThanOrEqual(4);
      expect(transcript.reads).toBeLessThanOrEqual(3);
      expect(data.reads).toBeLessThanOrEqual(5);
      expect(message.reads).toBeLessThanOrEqual(3);
      expect(tab.reads).toBeLessThanOrEqual(2);
    });
  }

  it('pages the last 50 nonqueued messages and the entire queue across the first lookahead boundary', async () => {
    const { id } = repository.threadCommands.create({ topic: 'Queue', instructions: '' });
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
    expect(repository.chatQueries.chatPage(id, historySize), 'queued IDs alone do not set hasMore').toMatchObject(
      expectedPage(messages, historySize),
    );
  });

  it('pages a thread shorter than its limit whole, an empty one empty, and keeps the queued last after a bulk add', async () => {
    await startApp({ systems: ['threads'] });
    const empty = repository.threadCommands.create({ topic: 'Empty', instructions: '' }).id as EARS.EntityId;
    expect(repository.chatQueries.chatPage(empty, 50)).toMatchObject({ messageIds: [], hasMore: false });

    const short = repository.threadCommands.create({ topic: 'Short', instructions: '' }).id as EARS.EntityId;
    const first = say(short, 'one');
    const waiting = say(short, 'waiting');
    repository.chatCommands.updateMessageState({ messageId: waiting, updates: { status: 'queued' } });
    // More than a page of two reads back from the end, so a queued message left behind them would be missed
    const imported = Array.from({ length: 8 }, (_, i) => ({ text: `imported ${i}`, sender: 'user' as const }));
    chatService.addMessagesToThread({ threadId: short, messages: imported });
    // The bulk command returns no IDs. Resolve the unique texts without relying on the page's order.
    const byText = new Map(
      query(EARS.Entity.Message)
        .pick(['text'] as const)
        .map((m) => [m.text, m.id]),
    );
    const importedIds = imported.map((m) => byText.get(m.text));
    expect(repository.chatQueries.chatPage(short, PAGE_SIZE)).toMatchObject({
      messageIds: [first, ...importedIds, waiting],
      hasMore: false,
    });
    expect(repository.chatQueries.chatPage(short, 2), 'the last two others, then the queued one, after the bulk add').toMatchObject({
      messageIds: [...importedIds.slice(-2), waiting],
      hasMore: true,
    });
  });

  it("moves a thread's queued messages after each message added, in their order, wherever they were, and no other thread's", async () => {
    await startApp({ systems: ['threads'] });
    const thread = repository.threadCommands.create({ topic: 'Queue', instructions: '' }).id as EARS.EntityId;
    const other = repository.threadCommands.create({ topic: 'Other', instructions: '' }).id as EARS.EntityId;
    const order = (id: EARS.EntityId) => query.ids(id).out(EARS.RelKind.CONTAINS, EARS.Entity.Message).ids();
    const queue = (id: EARS.EntityId) => repository.chatCommands.updateMessageState({ messageId: id, updates: { status: 'queued' } });

    const early = say(thread, 'early');
    const rest = Array.from({ length: 30 }, (_, i) => say(thread, `message ${i}`));
    // Queued in place, as no write of the app leaves one: it is still found, however far back
    write(early).set('status', 'queued');
    const [first, second] = [say(thread, 'first'), say(thread, 'second')];
    queue(first);
    queue(second);
    const elsewhere = say(other, 'elsewhere');
    queue(elsewhere);
    const otherBefore = order(other);
    const reply = repository.chatCommands.addMessage({ threadId: thread, text: 'reply', sender: 'assistant' }).id as EARS.EntityId;
    expect(order(thread)).toEqual([...rest, reply, early, first, second]);
    expect(order(other)).toEqual(otherBefore);

    const marker = repository.chatCommands.createMarkerMessage({ threadId: thread, text: 'summary' }).id;
    expect(order(thread).slice(-4)).toEqual([marker, early, first, second]);
  });

  it('runs the chat page again for a change on the page, not for one to a message before it', async () => {
    const { big, messages } = populate(1);
    const app = await startApp({ systems: ['threads'] });
    const chat = app.watchView<{ messageIds: string[] } | null>('threads', 'chat', { threadId: big, limit: PAGE_SIZE });
    expect(await chat.next()).toMatchObject({ ok: true, value: expectedPage(messages) });
    const last = messages.findLast((m) => m.sender === 'assistant')!;
    // Both writes in one turn, each one commit: a commit into what the page read while it waits to run is one whose
    // state it skips, so the count says whether the first write was one
    testCalls().start();
    transact(() => repository.chatCommands.updateMessageState({ messageId: messages[0]!.id, updates: { status: 'cancelled' } }));
    transact(() => repository.chatCommands.updateMessageState({ messageId: last.id, updates: { status: 'queued' } }));
    const update = await chat.next();
    const { watches } = testCalls().stop();
    expect(update).toMatchObject({
      ok: true,
      value: expectedPage([...messages.filter((m) => m.id !== last.id), { ...last, status: 'queued' }]),
    });
    expect(
      watches.map((w) => w.skipped),
      'the first message is far before the page, which reads none of it',
    ).toEqual([0]);
  });
});
