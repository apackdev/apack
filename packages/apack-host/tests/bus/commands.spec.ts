// A feature's commands are asked by name, as its system's asks are, and whoever asks is told how each ended: what it
// returned, what it refused, or that it broke. Nobody hears an answer they did not ask for, and work nobody waits for
// any more is told to stop.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { transact, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { currentClient, untypedAsk, untypedTell, type Message } from '@apackdev/sdk/events';
import type { CommandScope, FeatureCommands } from '@apackdev/sdk/framework';
import { resetTestData, startTestRuntime, takeSystemErrors, testCalls, testRootEvents } from '@apackdev/sdk/testing';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus, receiveClientEvent, UnknownClientEventError, type BackendBus } from '../../src/bus/index.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ entityTypes: [...HOST_ENTITY_TYPES, 'Memo'], packs: registry });

const PACK = 'memo-pack';
/** A feature that is commands and nothing else */
const MEMOS = `${PACK}/memos`;
/** A feature with a system, which answers an ask of its own beside the feature's command */
const DESK = `${PACK}/desk`;

/** What a command that waits is waiting on, which a case settles */
let release: (value: string) => void;
let fail: (error: unknown) => void;
/** The scope the last command that keeps it was given */
let scope: CommandScope;
/** What happened, in order */
let order: string[];

const waiting = () =>
  new Promise<string>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });

const memoCommands = {
  add: { run: ({ text }: { text: string }) => ({ added: text }) },
  /** Answers with what it is released with, or breaks with what it is failed with */
  wait: {
    run: (_args: object, given: CommandScope) => {
      scope = given;
      return waiting();
    },
  },
  /** Stops as `fetch` and a child process do: with the error its signal carries */
  stoppable: {
    run: async (_args: object, given: CommandScope) => {
      scope = given;
      await new Promise((_resolve, reject) => {
        given.signal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')));
      });
    },
  },
  rename: {
    refuses: ['name-taken'],
    run: async ({ to }: { to: string }, { refuse }: CommandScope) => {
      await Promise.resolve();
      throw refuse('name-taken', `"${to}" is taken`, { heldBy: 'memo-1' });
    },
  },
  crash: {
    run: () => {
      throw new Error('the disk gave out');
    },
  },
  count: {
    run: async (_args: object, { progress }: CommandScope) => {
      progress(1);
      await Promise.resolve();
      progress(2);
      return 3;
    },
  },
  list: {
    run: () =>
      untypedQuery('Memo')
        .pickAll()
        .map(({ text }) => text),
  },
  jot: { run: ({ text }: { text: string }) => untypedCreate('Memo', { text }).id() },
  jotTwo: {
    refuses: ['full'],
    run: ({ texts, room }: { texts: readonly [string, string]; room: boolean }, { refuse }: CommandScope) => {
      for (const text of texts) untypedCreate('Memo', { text });
      if (!room) throw refuse('full', 'There is no room for two');
    },
  },
  /** Not an `async` function, though it answers later: what it writes before it returns is its unit */
  jotAndWait: {
    run: ({ text }: { text: string }) => {
      untypedCreate('Memo', { text });
      return waiting();
    },
  },
  /** Writes in a unit of its own after waiting, and answers with the row */
  save: {
    run: async ({ text }: { text: string }) => {
      await Promise.resolve();
      return transact(() => untypedCreate('Memo', { text }).id());
    },
  },
  saveOutsideAUnit: {
    run: async ({ text }: { text: string }) => {
      await Promise.resolve();
      return untypedCreate('Memo', { text }).id();
    },
  },
  saveBeforeWaiting: { run: async ({ text }: { text: string }) => untypedCreate('Memo', { text }).id() },
  whoAsked: { run: (_args: object, { client }: CommandScope) => ({ given: client ?? null, handling: currentClient() ?? null }) },
  note: {
    run: () => {
      order.push('command');
    },
  },
} satisfies FeatureCommands;

type DeskAsks = { OPEN: { args: {}; answer: string } };
const desk = state<{ data: { opened: number } }, { type: 'KNOCK' }, DeskAsks>()({
  data: { opened: 0 },
  answers: { OPEN: () => 'opened by the system' },
  on: {
    KNOCK: () => {
      order.push('system');
    },
  },
});

function registerMemos(): void {
  registry.registerPack({
    id: PACK,
    features: {
      memos: { commands: memoCommands },
      desk: {
        system: { machine: desk, receives: ['KNOCK', 'OPEN'], asks: { OPEN: [] } },
        commands: {
          tidy: { run: () => 'tidied by the command' },
          knock: {
            run: () => {
              // Handled once this command has returned: a command is not inside the system's step, nor ahead of it
              untypedTell(DESK, { type: 'KNOCK' });
              order.push('command');
            },
          },
        },
        surface: { receives: [] },
      },
    },
  });
}

let bus: BackendBus;
let sent: Message[];
let stopListening: () => void;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  order = [];
  sent = [];
  resetTestData();
  registerMemos();
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  await settle();
  takeSystemErrors();
  stopListening = testRootEvents.onOutgoing((message) => {
    sent.push(message);
  });
});

afterEach(() => {
  stopListening();
  bus.stop();
  if (registry.getPackRegistration(PACK)) registry.unregisterPack(PACK);
  takeSystemErrors();
});

describe('a command', () => {
  it('answers with what it returns', async () => {
    expect(await untypedAsk(MEMOS, { type: 'add', text: 'milk' })).toEqual({ ok: true, value: { added: 'milk' } });
  });

  it('answers with what it resolves to', async () => {
    const answer = untypedAsk(MEMOS, { type: 'wait' });
    release('later');
    expect(await answer).toEqual({ ok: true, value: 'later' });
  });

  it('refuses with a kind to act on, a message to show and the detail beside them, and reports nothing', async () => {
    expect(await untypedAsk(MEMOS, { type: 'rename', to: 'shopping' })).toEqual({
      ok: false,
      failure: { kind: 'name-taken', message: '"shopping" is taken', heldBy: 'memo-1' },
    });
    expect(takeSystemErrors()).toEqual([]);
  });

  it('that breaks is answered as failed and reported to whoever wrote it, naming the command', async () => {
    expect(await untypedAsk(MEMOS, { type: 'crash' })).toEqual({
      ok: false,
      failure: { kind: 'failed', message: 'the disk gave out' },
    });
    const later = untypedAsk(MEMOS, { type: 'wait' });
    fail(new Error('the network gave out'));
    expect(await later).toEqual({ ok: false, failure: { kind: 'failed', message: 'the network gave out' } });
    expect(takeSystemErrors()).toEqual([
      expect.objectContaining({ source: MEMOS, operation: 'crash', message: 'the disk gave out', severity: 'diagnostic' }),
      expect.objectContaining({ source: MEMOS, operation: 'wait', message: 'the network gave out', severity: 'diagnostic' }),
    ]);
  });

  it('tells whoever asked how it is getting on, before it answers', async () => {
    const heard: unknown[] = [];
    const answer = await untypedAsk(MEMOS, { type: 'count' }, { heard: (update) => heard.push(update) });
    expect([...heard, answer]).toEqual([1, 2, { ok: true, value: 3 }]);
  });

  it('is told to stop when whoever asked stops waiting, and what it does after that is heard by nobody', async () => {
    const asking = new AbortController();
    const heard: unknown[] = [];
    const answer = untypedAsk(MEMOS, { type: 'wait' }, { signal: asking.signal, heard: (update) => heard.push(update) });
    expect(scope.signal.aborted).toBe(false);
    asking.abort();
    await expect(answer).rejects.toBe(asking.signal.reason);
    expect(scope.signal.aborted).toBe(true);
    scope.progress('too late');
    release('too late');
    await settle();
    expect(heard).toEqual([]);
  });

  it('that stops when it is told to has not failed', async () => {
    const asking = new AbortController();
    const answer = untypedAsk(MEMOS, { type: 'stoppable' }, { signal: asking.signal });
    asking.abort();
    await expect(answer).rejects.toBe(asking.signal.reason);
    await settle();
    expect(scope.signal.aborted).toBe(true);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is asked beside what the feature’s own system answers', async () => {
    expect(await untypedAsk(DESK, { type: 'tidy' })).toEqual({ ok: true, value: 'tidied by the command' });
    expect(await untypedAsk(DESK, { type: 'OPEN' })).toEqual({ ok: true, value: 'opened by the system' });
  });

  it('nobody declares is unavailable, on a feature with a system and on one without', async () => {
    const unavailable = { ok: false, failure: { kind: 'unavailable', message: expect.any(String) } };
    expect(await untypedAsk(MEMOS, { type: 'toString' })).toEqual(unavailable);
    expect(await untypedAsk(DESK, { type: 'nothing' })).toEqual(unavailable);
  });

  it('is taken in the order it was asked among everything else sent', async () => {
    untypedTell(DESK, { type: 'KNOCK' });
    await untypedAsk(MEMOS, { type: 'note' });
    untypedTell(DESK, { type: 'KNOCK' });
    expect(order).toEqual(['system', 'command', 'system']);
  });

  it('runs outside every step, so what it sends is handled after it returns', async () => {
    await untypedAsk(DESK, { type: 'knock' });
    expect(order).toEqual(['command', 'system']);
  });
});

describe('what a command writes', () => {
  const memos = async () => (await untypedAsk(MEMOS, { type: 'list' })) as { value: string[] };

  it('is one unit in a plain function, kept when it returns and gone when it refuses', async () => {
    expect(await untypedAsk(MEMOS, { type: 'jot', text: 'milk' })).toEqual({ ok: true, value: expect.stringContaining('Memo-') });
    expect(await untypedAsk(MEMOS, { type: 'jotTwo', texts: ['eggs', 'flour'], room: false })).toMatchObject({
      ok: false,
      failure: { kind: 'full' },
    });
    expect((await memos()).value).toEqual(['milk']);
    await untypedAsk(MEMOS, { type: 'jotTwo', texts: ['eggs', 'flour'], room: true });
    expect((await memos()).value.toSorted()).toEqual(['eggs', 'flour', 'milk']);
  });

  it('before a plain function returns a promise is that unit, whatever comes of the promise', async () => {
    const answer = untypedAsk(MEMOS, { type: 'jotAndWait', text: 'milk' });
    expect((await memos()).value).toEqual(['milk']);
    fail(new Error('the shop closed'));
    expect(await answer).toMatchObject({ ok: false, failure: { kind: 'failed' } });
    expect((await memos()).value).toEqual(['milk']);
  });

  it('needs a unit of its own in an async function', async () => {
    expect(await untypedAsk(MEMOS, { type: 'save', text: 'milk' })).toEqual({ ok: true, value: expect.stringContaining('Memo-') });
    for (const type of ['saveOutsideAUnit', 'saveBeforeWaiting'])
      expect(await untypedAsk(MEMOS, { type, text: 'eggs' })).toMatchObject({
        ok: false,
        failure: { kind: 'failed', message: expect.stringContaining('WROTE_OUTSIDE_A_STEP') },
      });
    expect((await memos()).value).toEqual(['milk']);
  });

  it('costs a unit only when there is something written', async () => {
    const calls = testCalls();
    calls.start();
    await memos();
    expect(calls.report().totals).toMatchObject({ read: { calls: 1 }, unit: { calls: 0 }, write: { calls: 0 } });
    await untypedAsk(MEMOS, { type: 'jotTwo', texts: ['eggs', 'flour'], room: true });
    expect(calls.stop().totals).toMatchObject({ unit: { calls: 1 }, write: { calls: 0 } });
  });
});

describe('a command a window asks', () => {
  const ask = (client: string, call: string, event: Message['event']) =>
    receiveClientEvent(registry, { to: MEMOS, event, sender: DESK, client, call });

  it('knows the connection that asked, and answers that one alone', async () => {
    ask('window:1', 'call-1', { type: 'whoAsked' });
    ask('window:2', 'call-2', { type: 'rename', to: 'shopping' });
    await settle();
    expect(sent).toEqual([
      expect.objectContaining({
        client: 'window:1',
        answering: 'call-1',
        event: expect.objectContaining({ answer: { given: 'window:1', handling: 'window:1' } }),
      }),
      expect.objectContaining({
        client: 'window:2',
        answering: 'call-2',
        event: expect.objectContaining({ failure: expect.objectContaining({ kind: 'name-taken' }) }),
      }),
    ]);
    expect(await untypedAsk(MEMOS, { type: 'whoAsked' })).toEqual({ ok: true, value: { given: null, handling: null } });
  });

  it('is told to stop when that window goes, and only that window’s is', async () => {
    ask('window:1', 'call-1', { type: 'wait' });
    const [first, answerFirst] = [scope, release];
    ask('window:2', 'call-2', { type: 'wait' });
    const [second, answerSecond] = [scope, release];
    testRootEvents.emitConnectionEnded('window:1');
    expect([first.signal.aborted, second.signal.aborted]).toEqual([true, false]);
    answerFirst('nobody hears this');
    answerSecond('heard');
    await settle();
    expect(sent).toEqual([expect.objectContaining({ client: 'window:2', event: expect.objectContaining({ answer: 'heard' }) })]);
  });

  it('must be one the feature declares', () => {
    expect(() => ask('window:1', 'call-1', { type: 'forget' })).toThrow(UnknownClientEventError);
  });
});

describe('a pack’s commands', () => {
  it('stop with the code they are: whoever asked is told so, and the next ask runs what is registered now', async () => {
    const before = untypedAsk(MEMOS, { type: 'wait' });
    const [stopped, answerStopped] = [scope, release];
    registry.unregisterPack(PACK);
    registry.registerPack({ id: PACK, features: { memos: { commands: { wait: { run: () => 'the new code' } } } } });
    expect(await before).toEqual({ ok: false, failure: { kind: 'abandoned', message: expect.any(String) } });
    expect(stopped.signal.aborted).toBe(true);
    answerStopped('too late');
    expect(await untypedAsk(MEMOS, { type: 'wait' })).toEqual({ ok: true, value: 'the new code' });
    registry.unregisterPack(PACK);
    expect(await untypedAsk(MEMOS, { type: 'wait' })).toMatchObject({ ok: false, failure: { kind: 'unavailable' } });
  });

  it('go on when another pack changes', async () => {
    const answer = untypedAsk(MEMOS, { type: 'wait' });
    registry.registerPack({ id: 'other-pack', features: {} });
    registry.unregisterPack('other-pack');
    expect(scope.signal.aborted).toBe(false);
    release('still here');
    expect(await answer).toEqual({ ok: true, value: 'still here' });
  });

  it('stop with the bus', async () => {
    const answer = untypedAsk(MEMOS, { type: 'wait' });
    bus.stop();
    expect(await answer).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    expect(scope.signal.aborted).toBe(true);
  });
});
