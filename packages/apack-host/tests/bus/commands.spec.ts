// A feature's commands are asked by name, as its system's asks are, and whoever asks is told how each ended: what it
// returned, what it refused, or that it broke. Nobody hears an answer they did not ask for, and work nobody waits for
// any more is told to stop.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state, type PortOutcome } from '@apackdev/state';
import { transact, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { currentClient, untypedAsk, untypedTell } from '@apackdev/sdk/events';
import type { CommandScope, FeatureCommands } from '@apackdev/sdk/framework';
import { resetTestData, startTestRuntime, takeSystemErrors, testCalls, testRootEvents } from '@apackdev/sdk/testing';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';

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
/** Has the desk take a step by itself, as a system does when a wait of its is over */
let stepByItself: () => void;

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
  given: { run: (args: object) => args },
  note: {
    run: () => {
      order.push('command');
    },
  },
} satisfies FeatureCommands;

type DeskAsks = { OPEN: { args: {}; answer: string } };
const desk = state<{ internal: { type: 'WOKEN' } }, { type: 'KNOCK' }, DeskAsks>()({
  setup: ({ raise }) => {
    stepByItself = () => raise({ type: 'WOKEN' });
  },
  internal: {
    // Asks, writes, and then breaks, which undoes what the step wrote
    WOKEN: () => {
      void untypedAsk(MEMOS, 'jot', { text: 'asked' }).then(() => order.push('command'));
      untypedCreate('Memo', { text: 'written' });
      order.push('step');
      throw new Error('the step broke');
    },
  },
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
        system: { machine: desk, receives: ['KNOCK'], asks: { OPEN: [] } },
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
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  order = [];
  resetTestData();
  registerMemos();
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  await settle();
  takeSystemErrors();
});

afterEach(() => {
  bus.stop();
  if (registry.getPackRegistration(PACK)) registry.unregisterPack(PACK);
  takeSystemErrors();
});

describe('a command', () => {
  it('answers with what it returns', async () => {
    expect(await untypedAsk(MEMOS, 'add', { text: 'milk' })).toEqual({ ok: true, value: { added: 'milk' } });
  });

  it('answers with what it resolves to', async () => {
    const answer = untypedAsk(MEMOS, 'wait');
    release('later');
    expect(await answer).toEqual({ ok: true, value: 'later' });
  });

  it('refuses with a kind to act on, a message to show and the detail beside them, and reports nothing', async () => {
    expect(await untypedAsk(MEMOS, 'rename', { to: 'shopping' })).toEqual({
      ok: false,
      failure: { kind: 'name-taken', message: '"shopping" is taken', heldBy: 'memo-1' },
    });
    expect(takeSystemErrors()).toEqual([]);
  });

  it('that breaks is answered as failed and reported to whoever wrote it, naming the command', async () => {
    expect(await untypedAsk(MEMOS, 'crash')).toEqual({
      ok: false,
      failure: { kind: 'failed', message: 'the disk gave out' },
    });
    const later = untypedAsk(MEMOS, 'wait');
    fail(new Error('the network gave out'));
    expect(await later).toEqual({ ok: false, failure: { kind: 'failed', message: 'the network gave out' } });
    expect(takeSystemErrors()).toEqual([
      expect.objectContaining({ source: MEMOS, operation: 'crash', message: 'the disk gave out', severity: 'diagnostic' }),
      expect.objectContaining({ source: MEMOS, operation: 'wait', message: 'the network gave out', severity: 'diagnostic' }),
    ]);
  });

  it('tells whoever asked how it is getting on, before it answers', async () => {
    const heard: unknown[] = [];
    const answer = await untypedAsk(MEMOS, 'count', {}, { heard: (update) => heard.push(update) });
    expect([...heard, answer]).toEqual([1, 2, { ok: true, value: 3 }]);
  });

  it('is told to stop when whoever asked stops waiting, and what it does after that is heard by nobody', async () => {
    const asking = new AbortController();
    const heard: unknown[] = [];
    const answer = untypedAsk(MEMOS, 'wait', {}, { signal: asking.signal, heard: (update) => heard.push(update) });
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
    const answer = untypedAsk(MEMOS, 'stoppable', {}, { signal: asking.signal });
    asking.abort();
    await expect(answer).rejects.toBe(asking.signal.reason);
    await settle();
    expect(scope.signal.aborted).toBe(true);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is asked beside what the feature’s own system answers', async () => {
    expect(await untypedAsk(DESK, 'tidy')).toEqual({ ok: true, value: 'tidied by the command' });
    expect(await untypedAsk(DESK, 'OPEN')).toEqual({ ok: true, value: 'opened by the system' });
  });

  it('nobody declares is unavailable, on a feature with a system and on one without', async () => {
    const unavailable = { ok: false, failure: { kind: 'unavailable', message: expect.any(String) } };
    expect(await untypedAsk(MEMOS, 'toString')).toEqual(unavailable);
    expect(await untypedAsk(DESK, 'nothing')).toEqual(unavailable);
  });

  it('is taken in the order it was asked among everything else sent', async () => {
    untypedTell(DESK, { type: 'KNOCK' });
    await untypedAsk(MEMOS, 'note');
    untypedTell(DESK, { type: 'KNOCK' });
    expect(order).toEqual(['system', 'command', 'system']);
  });

  it('runs outside every step, so what it sends is handled after it returns', async () => {
    await untypedAsk(DESK, 'knock');
    expect(order).toEqual(['command', 'system']);
  });

  it('asked from a step a system takes by itself runs once that is over, and keeps what it wrote when the step is undone', async () => {
    stepByItself();
    await settle();
    expect(order).toEqual(['step', 'command']);
    expect(await untypedAsk(MEMOS, 'list')).toEqual({ ok: true, value: ['asked'] });
  });

  it('is given an object, whatever it was asked with', async () => {
    const given: unknown[] = [];
    for (const args of [{ text: 'milk' }, undefined, 'milk', [1]])
      bus.ask({ to: MEMOS, name: 'given', args, onProgress: () => {}, onDone: (outcome) => given.push(outcome.ok && outcome.value) });
    expect(given).toEqual([{ text: 'milk' }, {}, {}, {}]);
  });
});

describe('what a command writes', () => {
  const memos = async () => (await untypedAsk(MEMOS, 'list')) as { value: string[] };

  it('is one unit in a plain function, kept when it returns and gone when it refuses', async () => {
    expect(await untypedAsk(MEMOS, 'jot', { text: 'milk' })).toEqual({ ok: true, value: expect.stringContaining('Memo-') });
    expect(await untypedAsk(MEMOS, 'jotTwo', { texts: ['eggs', 'flour'], room: false })).toMatchObject({
      ok: false,
      failure: { kind: 'full' },
    });
    expect((await memos()).value).toEqual(['milk']);
    await untypedAsk(MEMOS, 'jotTwo', { texts: ['eggs', 'flour'], room: true });
    expect((await memos()).value.toSorted()).toEqual(['eggs', 'flour', 'milk']);
  });

  it('before a plain function returns a promise is that unit, whatever comes of the promise', async () => {
    const answer = untypedAsk(MEMOS, 'jotAndWait', { text: 'milk' });
    expect((await memos()).value).toEqual(['milk']);
    fail(new Error('the shop closed'));
    expect(await answer).toMatchObject({ ok: false, failure: { kind: 'failed' } });
    expect((await memos()).value).toEqual(['milk']);
  });

  it('needs a unit of its own in an async function', async () => {
    expect(await untypedAsk(MEMOS, 'save', { text: 'milk' })).toEqual({ ok: true, value: expect.stringContaining('Memo-') });
    for (const name of ['saveOutsideAUnit', 'saveBeforeWaiting'])
      expect(await untypedAsk(MEMOS, name, { text: 'eggs' })).toMatchObject({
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
    await untypedAsk(MEMOS, 'jotTwo', { texts: ['eggs', 'flour'], room: true });
    expect(calls.stop().totals).toMatchObject({ unit: { calls: 1 }, write: { calls: 0 } });
  });
});

describe('a command asked on a connection', () => {
  /** Asks as the server does for a window: with its connection, which leaves what it asked when it ends */
  function asked(client: string, name: string) {
    const answers: PortOutcome[] = [];
    const leave = bus.ask({ to: MEMOS, name, args: {}, client, onProgress: () => {}, onDone: (outcome) => answers.push(outcome) });
    return { answers, leave };
  }

  it('knows which that is, and that it is none when the backend asks', async () => {
    expect(asked('window:1', 'whoAsked').answers).toEqual([{ ok: true, value: { given: 'window:1', handling: 'window:1' } }]);
    expect(await untypedAsk(MEMOS, 'whoAsked')).toEqual({ ok: true, value: { given: null, handling: null } });
  });

  it('is told to stop when that connection leaves it, and no other is', async () => {
    const one = asked('window:1', 'wait');
    const [first, answerFirst] = [scope, release];
    const two = asked('window:2', 'wait');
    const [second, answerSecond] = [scope, release];
    one.leave();
    expect([first.signal.aborted, second.signal.aborted]).toEqual([true, false]);
    answerFirst('nobody hears this');
    answerSecond('heard');
    await settle();
    expect([one.answers, two.answers]).toEqual([[], [{ ok: true, value: 'heard' }]]);
  });
});

describe('a pack’s commands', () => {
  it('stop with the code they are: whoever asked is told so, and the next ask runs what is registered now', async () => {
    const before = untypedAsk(MEMOS, 'wait');
    const [stopped, answerStopped] = [scope, release];
    registry.unregisterPack(PACK);
    registry.registerPack({ id: PACK, features: { memos: { commands: { wait: { run: () => 'the new code' } } } } });
    expect(await before).toEqual({ ok: false, failure: { kind: 'abandoned', message: expect.any(String) } });
    expect(stopped.signal.aborted).toBe(true);
    answerStopped('too late');
    expect(await untypedAsk(MEMOS, 'wait')).toEqual({ ok: true, value: 'the new code' });
    registry.unregisterPack(PACK);
    expect(await untypedAsk(MEMOS, 'wait')).toMatchObject({ ok: false, failure: { kind: 'unavailable' } });
  });

  it('go on when another pack changes', async () => {
    const answer = untypedAsk(MEMOS, 'wait');
    registry.registerPack({ id: 'other-pack', features: {} });
    registry.unregisterPack('other-pack');
    expect(scope.signal.aborted).toBe(false);
    release('still here');
    expect(await answer).toEqual({ ok: true, value: 'still here' });
  });

  it('stop with the bus', async () => {
    const answer = untypedAsk(MEMOS, 'wait');
    bus.stop();
    expect(await answer).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    expect(scope.signal.aborted).toBe(true);
  });
});
