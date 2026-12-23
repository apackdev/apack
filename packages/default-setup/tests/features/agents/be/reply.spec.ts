// A reply as it is written: what the windows are sent of it and when, what the rows hold, and what writing them costs.
//
// On a clock the spec moves, since the subject is what happens when. What is written is read back from the store.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testRootEvents } from '@apackdev/sdk/testing';
import { completeLeftReply, createReply, formatDuration, type Reply } from '#features/agents/be/reply.ts';
import { addSession, addTurn, turnById } from '#features/agents/be/repository.ts';
import { createSummary } from '#features/agents/be/summary.ts';
import type { Turn } from '../../../../src/features/agents/entities.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import type { Message } from '../../../../src/features/threads/entities.ts';
import { transact } from '#generated/ears.ts';
import { chatQueries, threadCommands, chatCommands } from '../../../../src/features/threads/be/repository/index.ts';

/** What a window is sent of a message's text, or of its thinking: more of it, from where it was */
interface Fed {
  type: string;
  at: number;
  text: string;
  done?: true;
  /** What the row held by then */
  row: string;
}

/** Every way a message's rows are written, each of which costs what it is given */
const WRITES = [
  'updateMessageState',
  'updateMessageBlock',
  'appendMessageText',
  'appendMessageBlockText',
  'updateMessageToolEntry',
] as const;

let turn: Turn;
let reply: Reply;
let fed: Fed[];
let written: Array<{ how: string; bytes: number }>;
let stopListening: () => void;

const messages = () => chatQueries.threadData(turn.thread)!.messages as Message[];
const blockOf = (type: string, message = messages().at(-1)!) => message.blocks!.find((block) => block.type === type)!;
const textFed = (type: string) => fed.filter((each) => each.type === type).reduce((text, each) => text.slice(0, each.at) + each.text, '');
const of = (how: string) => written.filter((each) => each.how === how);

beforeEach(() => {
  vi.useFakeTimers();
  turn = transact(() => {
    const { id: thread } = threadCommands.create({ topic: 'A chat', instructions: '' });
    const session = addSession({ thread, provider: 'claude-code' });
    return turnById(addTurn({ thread, session, state: 'running', requests: [] }))!;
  });
  reply = createReply(turn);
  fed = [];
  written = [];
  stopListening = testRootEvents.onSurfaceSend(({ event }) => {
    if (!event.type.endsWith('_TEXT_APPENDED')) return;
    fed.push({ ...(event as unknown as Omit<Fed, 'row'>), row: messages().at(-1)!.text });
  });
  for (const how of WRITES) {
    const write = chat[how] as (...args: unknown[]) => unknown;
    vi.spyOn(chat, how).mockImplementation((...args: unknown[]) => {
      written.push({ how, bytes: JSON.stringify(args).length });
      return write(...args) as never;
    });
  }
});
afterEach(() => {
  stopListening();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('what it says', () => {
  const words = (count: number, ms: number) => {
    for (let i = 0; i < count; i++) {
      reply.say(`word${i} `, 'one');
      vi.advanceTimersByTime(ms);
    }
  };

  it('is sent to the windows piece by piece, whole and in order', () => {
    words(40, 30);
    reply.end({ outcome: 'done' });
    const said = Array.from({ length: 40 }, (_, i) => `word${i} `).join('');
    expect(textFed('MESSAGE_TEXT_APPENDED')).toBe(said);
    const places = fed.map(({ at }) => at);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
    expect(messages().at(-1)).toMatchObject({ text: said, sender: 'assistant', turn: turn.id });
  });

  it('gets to the windows a dozen times a second at most, and to the row four', () => {
    words(100, 10);
    expect(fed.length).toBeGreaterThanOrEqual(10);
    expect(fed.length).toBeLessThanOrEqual(13);
    expect(of('appendMessageText').length).toBeGreaterThanOrEqual(3);
    expect(of('appendMessageText').length).toBeLessThanOrEqual(4);
  });

  it('is all in the row before a window hears that it is done, and goes back to that', () => {
    words(3, 10);
    reply.end({ outcome: 'done' });
    expect(fed.filter(({ done }) => done)).toEqual([expect.objectContaining({ row: 'word0 word1 word2 ' })]);
    expect(fed.at(-1)!.done).toBe(true);
  });

  it('is sent once', () => {
    words(1, 1000);
    vi.advanceTimersByTime(5000);
    expect(fed).toHaveLength(1);
    expect(of('appendMessageText')).toHaveLength(1);
  });

  it('has a paragraph for each thing it says', () => {
    reply.say('one', 'a');
    reply.say(' more', 'a');
    reply.say('two\n', 'b');
    reply.say('three', 'c');
    reply.end({ outcome: 'done' });
    expect(messages().at(-1)!.text).toBe('one more\n\ntwo\n\nthree');
  });

  it('ends with why the turn failed', () => {
    reply.say('hello', 'a');
    reply.end({ outcome: 'failed', error: 'it is gone' });
    expect(messages().at(-1)!.text).toBe('hello\n\n⚠️ it is gone');
  });

  it('leaves no message where there was nothing to say', () => {
    reply.end({ outcome: 'done' });
    expect(messages()).toEqual([]);
  });

  it('is written no more once it is dropped', () => {
    reply.say('hello', 'a');
    reply.drop();
    vi.advanceTimersByTime(5000);
    expect(messages().at(-1)!.text).toBe('');
  });
});

describe('what it thinks', () => {
  it('is there at once, and is timed over every stretch of it', () => {
    reply.think('First.', 'a');
    expect(blockOf('thinking').props).toMatchObject({ content: 'First.', label: 'Thinking', state: 'streaming' });
    vi.advanceTimersByTime(2000);
    reply.say('Well', 'b');
    expect(blockOf('thinking').props).toMatchObject({ label: 'Thought for 2.0s', state: 'done' });
    vi.advanceTimersByTime(60_000);

    reply.think('Then more.', 'c');
    vi.advanceTimersByTime(3000);
    reply.end({ outcome: 'done' });
    expect(messages()).toHaveLength(1);
    expect(blockOf('thinking').props).toMatchObject({ content: 'First.\n\nThen more.', label: 'Thought for 5.0s', state: 'done' });
    // The first of it came with the block, and the windows were sent the rest
    const sent = fed.filter(({ type, text }) => type === 'MESSAGE_BLOCK_TEXT_APPENDED' && text);
    expect(sent.map(({ at, text }) => [at, text])).toEqual([[6, '\n\nThen more.']]);
  });
});

describe('the tools it uses', () => {
  const entries = (message = messages().at(-1)!) =>
    (blockOf('tool-activity', message).props.entries as Array<Record<string, unknown>>).map(({ tool, status }) => `${tool} ${status}`);

  it('are there as they start, and are written each on its own', () => {
    reply.use('1', { tool: 'Read', summary: 'a.txt', status: 'running', details: { input: { file: 'a.txt' } } });
    reply.use('2', { tool: 'Bash', summary: 'make', status: 'running' });
    expect(entries()).toEqual(['Read running', 'Bash running']);
    written = [];
    reply.use('1', { status: 'ok', durationMs: 12, details: { output: 'the text' } });
    expect(entries()).toEqual(['Read ok', 'Bash running']);
    expect(written.map(({ how }) => how)).toEqual(['updateMessageToolEntry']);
  });

  it('keep what was said of them before, and the start of what they gave in a line', () => {
    reply.use('1', { tool: 'Bash', summary: 'make', status: 'running', details: { input: { command: 'make' } } });
    reply.use('1', { status: 'error', details: { error: 'x'.repeat(200) } });
    reply.end({ outcome: 'done' });
    const { id } = messages().at(-1)!;
    const [entry] = chatQueries.blocksForCopy(id)[0].props.entries as Array<Record<string, unknown>>;
    expect(entry).toMatchObject({ summary: 'make', details: { input: { command: 'make' }, error: 'x'.repeat(200) } });
    expect(entry.outputSummary).toBe(`${'x'.repeat(117)}…`);
  });

  it.each([
    ['done', { outcome: 'done' }, 'ok', 'done'],
    ['stopped', { outcome: 'stopped' }, 'denied', 'done'],
    ['failed', { outcome: 'failed', error: 'it is gone' }, 'error', 'error'],
  ] as const)('end as the turn did where nothing was said of how they went: %s', (_, how, status, state) => {
    reply.use('1', { tool: 'Bash', summary: 'make', status: 'running' });
    reply.end(how);
    expect(entries()).toEqual([`Bash ${status}`]);
    expect(blockOf('tool-activity').props.state).toBe(state);
  });

  it('are at work while one runs, and not while it waits for the user', () => {
    const state = () => blockOf('tool-activity', messages()[0]).props.state;
    reply.use('1', { tool: 'Bash', summary: 'make', status: 'running' });
    expect(state()).toBe('streaming');
    reply.pause();
    expect(state()).toBe('done');
    reply.goOn();
    expect(state()).toBe('streaming');
    reply.use('1', { status: 'ok' });
    expect(state()).toBe('done');
    expect(messages()).toHaveLength(1);
  });

  it('are linked to what they changed', () => {
    reply.use('1', { tool: 'Edit', summary: 'a.txt', status: 'ok' });
    reply.end({ outcome: 'done' });
    reply.linkChanges({ artifactId: turn.id, label: '1 file' });
    expect(entries()).toEqual(['Edit ok']);
    expect(blockOf('tool-activity').props.artifactRef).toEqual({ artifactId: turn.id, label: '1 file' });
  });
});

it('goes on in a message below what the user was asked, each of them complete', () => {
  reply.say('Shall I?', 'a');
  reply.use('1', { tool: 'Bash', summary: 'make', status: 'running' });
  reply.pause();
  expect(messages()[0]).toMatchObject({ text: 'Shall I?', responseTimestamp: expect.any(Number) });
  reply.goOn();
  reply.use('1', { status: 'ok' });
  reply.say('Done', 'b');
  reply.end({ outcome: 'done' });
  expect(messages().map(({ text, blocks = [] }) => [text, blocks.length])).toEqual([
    ['Shall I?', 1],
    ['Done', 0],
  ]);
  expect(turnById(turn.id)!.reply).toBe(messages()[1].id);
});

/**
 * What the store is given of a reply against what it holds of it in the end. Writing the whole of it each time it grows
 * comes to fifty times as much for the text below, and to more the longer it is
 */
describe('what it costs to keep', () => {
  const kept = () => JSON.stringify(messages().map(({ id, text }) => [text, chatQueries.blocksForCopy(id)])).length;
  const cost = () => written.reduce((all, { bytes }) => all + bytes, 0);

  it.each(['say', 'think'] as const)('is a few times what is left of a long one, to %s', (how) => {
    for (let i = 0; i < 720; i++) {
      reply[how]('x'.repeat(50), 'one');
      vi.advanceTimersByTime(250);
    }
    reply.end({ outcome: 'done' });
    expect(kept()).toBeGreaterThan(36_000);
    expect(cost()).toBeLessThan(kept() * 5);
  });

  it('is a few times what is left of one with many tools, and much said between them', () => {
    for (let i = 0; i < 100; i++) {
      reply.think('hmm '.repeat(10), `t${i}`);
      vi.advanceTimersByTime(300);
      const id = String(i);
      reply.use(id, { tool: 'Bash', summary: `make ${i}`, status: 'running', details: { input: { command: `make ${i}` } } });
      vi.advanceTimersByTime(300);
      reply.use(id, { status: 'ok', durationMs: 300, details: { output: 'made '.repeat(50) } });
      reply.say(`Made ${i}. `.repeat(5), `s${i}`);
      vi.advanceTimersByTime(300);
    }
    reply.end({ outcome: 'done' });
    expect(kept()).toBeGreaterThan(30_000);
    expect(cost()).toBeLessThan(kept() * 5);
  });
});

describe('a reply that was left by an app that went', () => {
  it('is completed with what it had, and says why it goes no further', () => {
    reply.think('First.', 'a');
    reply.use('1', { tool: 'Read', summary: 'a.txt', status: 'ok' });
    reply.use('2', { tool: 'Bash', summary: 'make', status: 'running' });
    reply.say('Making', 'b');
    vi.advanceTimersByTime(300);
    transact(() => completeLeftReply(turnById(turn.id)!, { outcome: 'failed', error: 'it is gone' }));
    const [message] = messages();
    expect(message).toMatchObject({ text: 'Making\n\n⚠️ it is gone', responseTimestamp: expect.any(Number) });
    expect(blockOf('thinking', message).props).toMatchObject({ content: 'First.', state: 'done' });
    expect(blockOf('tool-activity', message).props).toMatchObject({
      state: 'error',
      entries: [
        { tool: 'Read', status: 'ok' },
        { tool: 'Bash', status: 'error' },
      ],
    });
  });

  it('is said to have come to nothing where it had not begun', () => {
    transact(() => completeLeftReply(turn, { outcome: 'failed', error: 'it is gone' }));
    expect(messages()).toMatchObject([{ text: '⚠️ it is gone', sender: 'assistant' }]);
  });

  it('is left as it is where it was complete', () => {
    reply.use('1', { tool: 'Read', summary: 'a.txt', status: 'ok' });
    reply.say('Read', 'a');
    reply.end({ outcome: 'done' });
    const before = messages();
    transact(() => completeLeftReply(turnById(turn.id)!, { outcome: 'stopped' }));
    expect(messages()).toEqual(before);
  });
});

describe('what a session is shortened to', () => {
  const said = (text: string) => transact(() => chatCommands.addMessage({ threadId: turn.thread, text, sender: 'user' }).id);

  it('takes the place of what it sums up once it is whole', () => {
    const before = said('hello');
    const summary = createSummary(turn, 'Claude Code');
    summary.say('We said ', 'a');
    summary.say('hello.', 'a');
    expect(messages()).toHaveLength(1);
    summary.end({ outcome: 'done' });
    expect(messages()).toMatchObject([
      { id: before, compacted: true },
      { sender: 'marker', text: 'We said hello.', turn: turn.id },
    ]);
  });

  it('is not known where the agent keeps it to itself, and hides nothing', () => {
    said('hello');
    createSummary(turn, 'Codex').end({ outcome: 'done' });
    expect(messages()).toMatchObject([{ text: 'hello' }, { sender: 'system', text: 'Codex compacted the conversation up to here.' }]);
    expect(messages()[0].compacted).toBeUndefined();
  });

  it.each([
    ['stopped', { outcome: 'stopped' }, []],
    ['failed', { outcome: 'failed', error: 'it is gone' }, ['⚠️ it is gone']],
  ] as const)('is nothing where the turn %s', (_, how, texts) => {
    said('hello');
    const summary = createSummary(turn, 'Claude Code');
    summary.say('We said ', 'a');
    summary.end(how);
    expect(messages().map(({ text }) => text)).toEqual(['hello', ...texts]);
    expect(messages()[0].compacted).toBeUndefined();
  });
});

it.each([
  [900, '0.9s'],
  [59_900, '59.9s'],
  [125_000, '2m 5s'],
])('says %i ms as %s', (ms, said) => expect(formatDuration(ms)).toBe(said));
