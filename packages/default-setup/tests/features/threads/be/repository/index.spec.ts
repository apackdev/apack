// What the rows of a thread are left with by what is done to them.
import { describe, expect, it } from 'vitest';
import { threadCommands, chatCommands, threadQueries, chatQueries } from '#features/threads/be/repository/index.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

const thread = () => threadCommands.create({ topic: 'A chat', instructions: '' }).id as IdOf<'Thread'>;

it('copies a cancelled message into a fork as cancelled, being one the agent was never sent', () => {
  const source = thread();
  const target = thread();
  const say = (text: string) => chatCommands.addMessage({ threadId: source, text, sender: 'user' }).id;
  say('sent');
  chatCommands.updateMessageState({ messageId: say('withdrawn'), updates: { status: 'cancelled' } });
  const last = say('sent after it');

  chatCommands.copyMessagesUpTo({ sourceThreadId: source, targetThreadId: target, upToMessageId: last });

  expect(threadQueries.messages(target).map(({ text, status }) => [text, status])).toEqual([
    ['sent', undefined],
    ['withdrawn', 'cancelled'],
    ['sent after it', undefined],
  ]);
});

it('takes away what a change gives as nothing, by which a script asks the user again', () => {
  const asked = chatCommands.addMessage({ threadId: thread(), text: 'Which one?', sender: 'assistant' }).id;
  const answer = () => chatQueries.messageById(asked);
  chatCommands.updateMessageBlockResponse({ messageId: asked, response: 'blue' });
  chatCommands.updateMessageState({ messageId: asked, updates: { asideText: 'Selected: blue' } });
  expect(answer()).toMatchObject({ blockResponse: 'blue', responseTimestamp: expect.any(Number) });

  chatCommands.updateMessageState({ messageId: asked, updates: { responseTimestamp: undefined, blockResponse: undefined } });

  expect(answer()).toMatchObject({ text: 'Which one?', asideText: 'Selected: blue' });
  expect([answer()?.blockResponse, answer()?.responseTimestamp]).toEqual([undefined, undefined]);
});

describe('a marker, which hides what it sums up', () => {
  const say = (threadId: IdOf, text: string) => chatCommands.addMessage({ threadId, text, sender: 'user' }).id;
  const hiddenIn = (threadId: IdOf) => threadQueries.messages(threadId).flatMap(({ text, compacted }) => (compacted ? [text] : []));
  const summedUp = () => {
    const threadId = thread();
    const first = say(threadId, 'one');
    const second = say(threadId, 'two');
    const { id: marker } = chatCommands.createMarkerMessage({ threadId, text: 'one and two' });
    return { threadId, first, second, marker, last: say(threadId, 'three') };
  };

  it('shows it again once the marker is taken back', () => {
    const { threadId, second, last } = summedUp();
    chatCommands.softDeleteMessagesAfter({ threadId, messageId: last });
    expect(hiddenIn(threadId)).toEqual(['one', 'two']);
    chatCommands.softDeleteMessagesAfter({ threadId, messageId: second });
    expect(threadQueries.messages(threadId).map(({ text }) => text)).toEqual(['one']);
    expect(hiddenIn(threadId)).toEqual([]);
  });

  it('leaves hidden what an earlier one hides as well', () => {
    const { threadId, marker, last } = summedUp();
    // Shown, and so summed up by the next one too
    chatCommands.toggleMarkerCompacted(marker, false);
    chatCommands.createMarkerMessage({ threadId, text: 'all three' });
    expect(hiddenIn(threadId)).toEqual(['one', 'two', 'three']);
    chatCommands.softDeleteMessagesAfter({ threadId, messageId: last });
    expect(hiddenIn(threadId)).toEqual(['one', 'two']);
  });

  it('from a message on leaves what was said before in sight, and hides an earlier marker with the rest', () => {
    const { threadId, marker, last } = summedUp();
    const { id: later } = chatCommands.createMarkerMessage({ threadId, text: 'three', from: last });
    expect(hiddenIn(threadId)).toEqual(['one', 'two', 'three']);
    chatCommands.toggleMarkerCompacted(marker, false);
    expect(hiddenIn(threadId)).toEqual(['three']);

    chatCommands.softDeleteMessagesAfter({ threadId, messageId: later });
    chatCommands.createMarkerMessage({ threadId, text: 'two and three', from: marker });
    expect(hiddenIn(threadId)).toEqual(['one and two', 'three']);
  });

  it('hides it in a copy of the thread too, and is what shows it there', () => {
    const { threadId, last } = summedUp();
    const copy = thread();
    const copies = chatCommands.copyMessagesUpTo({ sourceThreadId: threadId, targetThreadId: copy, upToMessageId: last });
    expect(hiddenIn(copy)).toEqual(['one', 'two']);
    const [, , marker] = threadQueries.messages(copy);
    chatCommands.toggleMarkerCompacted(marker.id as IdOf, false);
    expect([hiddenIn(copy), hiddenIn(threadId)]).toEqual([[], ['one', 'two']]);
    expect(copies.size).toBe(4);
  });

  it('that is not copied hides nothing in the copy', () => {
    const { threadId, second } = summedUp();
    const copy = thread();
    chatCommands.copyMessagesUpTo({ sourceThreadId: threadId, targetThreadId: copy, upToMessageId: second });
    expect(hiddenIn(copy)).toEqual([]);
  });
});

/**
 * **A block is destroyed from two places and only one remembered its children.**
 *
 * A message being trashed or destroyed walks them; `removeMessageBlock` destroyed the block alone, which
 * left its text segments and tool entries as rows nothing reaches — invisible, since no read starts from
 * them. One function discards them now, so a third caller cannot forget.
 */
it("takes a block's children with it when the block is removed", () => {
  const threadId = thread();
  const { id } = chatCommands.addMessage({
    threadId,
    text: 'working',
    sender: 'assistant',
    blocks: [{ type: 'tool-activity', props: { state: 'streaming' } }],
  });
  const blockId = query.ids(id).outEdges('has_block', 'Block')[0]!.target;
  chatCommands.writeToolEntry({ blockId, entry: { id: 'tool-1', tool: 'Read', summary: 'a.ts', status: 'ok' } });
  chatCommands.appendMessageBlockText({ blockId, at: 0, text: 'thinking' });
  expect(query('ToolEntry').ids()).toHaveLength(1);
  expect(query('BlockText').ids()).toHaveLength(1);

  chatCommands.removeMessageBlock({ messageId: id, type: 'tool-activity' });

  expect(query('ToolEntry').ids()).toEqual([]);
  expect(query('BlockText').ids()).toEqual([]);
});

/**
 * **A position taken from the count collides the moment one is removed.**
 *
 * Two blocks at 0 and 1, remove the first, and a count gives the next one 1 — beside the block already
 * there, so the order a read sorts by is a tie and which comes first is arbitrary. The position is the
 * furthest recorded plus one, which stays unique for the life of the message.
 */
it('gives a block added after a removal a position of its own', () => {
  const threadId = thread();
  const { id } = chatCommands.addMessage({
    threadId,
    text: 'working',
    sender: 'assistant',
    blocks: [
      { type: 'thinking', props: { content: 'first' } },
      { type: 'tool-activity', props: { state: 'done' } },
    ],
  });

  chatCommands.removeMessageBlock({ messageId: id, type: 'thinking' });
  chatCommands.writeMessageBlock({ messageId: id, block: { type: 'markdown', props: { content: 'last' } } });

  const positions = query
    .ids(id)
    .outEdges('has_block', 'Block')
    .map((edge) => (edge.info as { index: number }).index);
  expect(new Set(positions).size, `two blocks share a position: ${positions.join(', ')}`).toBe(positions.length);
  // And the order a read gives them follows: the survivor, then the new one
  expect(chatQueries.messageById(id)?.blocks?.map((block) => block.type)).toEqual(['tool-activity', 'markdown']);
});

/**
 * **A copied block must name its own row, and bring its entries' details with it.**
 *
 * `props.blockId` is what the component asks `entryDetails` for, so a block copied with the id it was read
 * under asks about a row in the thread it came from — one that is gone the moment that thread is deleted,
 * and one an import's database never had. And a read leaves `details` out on purpose, so a fork or an
 * export that copied what it read dropped every tool call's input and output silently.
 */
it("gives a copied block its own row and keeps its entries' details", () => {
  const source = thread();
  const { id: messageId } = chatCommands.addMessage({
    threadId: source,
    text: 'working',
    sender: 'assistant',
    blocks: [{ type: 'tool-activity', props: { state: 'done' } }],
  });
  const blockId = query.ids(messageId).outEdges('has_block', 'Block')[0]!.target;
  chatCommands.writeToolEntry({
    blockId,
    entry: { id: 'tool-1', tool: 'Read', summary: 'a.ts', status: 'ok', details: { output: 'the whole file' } },
  });
  chatCommands.compactMessageBlock({ blockId });

  // What a copier reads, which is what a fork and an export both write somewhere else
  const copied = chatQueries.blocksForCopy(messageId);
  expect(copied[0]!.props.entries, 'the details travel with the entry').toMatchObject([{ details: { output: 'the whole file' } }]);

  const target = thread();
  const { id: forked } = chatCommands.addMessage({
    threadId: target,
    text: 'working',
    sender: 'assistant',
    blocks: copied,
  });
  const newBlock = query.ids(forked).outEdges('has_block', 'Block')[0]!.target;

  expect(newBlock, 'a new row').not.toBe(blockId);
  const props = chatQueries.messageById(forked)?.blocks?.[0]?.props;
  expect(props?.blockId, 'which is the row the copy names').toBe(newBlock);
  // Held under the block's own attribute, as the app holds them — not left in the props a read carries
  expect((props?.entries as unknown[] | undefined)?.[0]).not.toHaveProperty('details');
  expect(chatQueries.entryDetails(newBlock)).toEqual({ 'tool-1': { output: 'the whole file' } });
});

it('takes what a message holds with it when it is deleted, and leaves the others theirs', () => {
  const threadId = thread();
  const [gone, kept] = ['one', 'two'].map((text) => {
    const { id } = chatCommands.addMessage({
      threadId,
      text,
      sender: 'assistant',
      blocks: [{ type: 'tool-activity', props: { state: 'done' } }],
    });
    const blockId = query.ids(id).outEdges('has_block', 'Block')[0]!.target;
    chatCommands.writeToolEntry({ blockId, entry: { id: `tool-${text}`, tool: 'Read', summary: 'a.ts', status: 'ok' } });
    chatCommands.appendMessageBlockText({ blockId, at: 0, text: 'thinking' });
    chatCommands.appendMessageText({ messageId: id, at: text.length, text: ' more' });
    return { id, blockId };
  }) as [Record<'id' | 'blockId', IdOf>, Record<'id' | 'blockId', IdOf>];

  chatCommands.deleteMessage(gone.id);

  expect(query('Message').ids()).toEqual([kept.id]);
  expect(query('Block').ids()).toEqual([kept.blockId]);
  for (const type of ['ToolEntry', 'BlockText', 'MessageText'] as const) expect(query(type).ids(), type).toHaveLength(1);
});
