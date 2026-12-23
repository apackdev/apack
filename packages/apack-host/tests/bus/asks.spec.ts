// What is asked of a system over the bus is answered once, whatever happens to it, and in its turn among everything else
// that reaches the features. A feature's commands, which are asked the same way, are in `commands.spec.ts`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answered, forNet, type PortOutcome } from '@apackdev/state';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { currentClient, untypedAsk, untypedBroadcast, untypedTell } from '@apackdev/sdk/events';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

const COUNTER = 'counter-pack/counter';
const LEDGER = 'counter-pack/ledger';

type CounterEvents = { type: 'OPEN' } | { type: 'BUMP' } | { type: 'ASK_BETWEEN' } | { type: 'ASK_AND_LEAVE' };
type CounterAsks = {
  /** Taken only while open */
  COUNT: { args: {}; answer: number };
  READ: { args: {}; answer: number };
  FIND: { args: { id: string }; answer: string; refuses: { 'not-found': { id: string } } };
  /** Answered with what a case releases it with, which is the count from then on */
  WAIT: { args: {}; answer: number; progress: string };
  WHO_ASKS: { args: {}; answer: { handling?: string; later?: string } };
  ANNOUNCE: { args: {}; answer: void };
};
interface Net {
  systems: { [COUNTER]: { events: CounterEvents; asks: CounterAsks }; [LEDGER]: { events: { type: 'NOTE'; text: string }; asks: {} } };
  surfaces: { [COUNTER]: { events: { type: 'COUNTED'; text: string } } };
  views: {};
  peers: {};
}
const netState = forNet<Net>();

let bus: BackendBus;
/** Answers what WAIT has not answered yet, the oldest first */
let releases: Array<(count: number) => void>;
/** The signal WAIT was last given */
let signal: AbortSignal;
/** What happened, in order */
let order: string[];

const counter = netState<{ data: { count: number }; states: { closed: {}; open: {} } }, CounterEvents, CounterAsks>()({
  data: { count: 41 },
  initial: 'closed',
  on: {
    BUMP: (_event, { data }) => ({ data: { count: data.count + 1 } }),
    ASK_BETWEEN: () => {
      untypedTell(COUNTER, { type: 'BUMP' });
      ask('READ', {}, (outcome) => order.push(`read ${outcome.ok && outcome.value}`));
      untypedTell(COUNTER, { type: 'BUMP' });
    },
    ASK_AND_LEAVE: () => ask('WAIT')(),
  },
  answers: {
    READ: (_args, { data }) => data.count,
    FIND: ({ id }, { refuse }) => {
      throw refuse('not-found', `There is no ${id}`, { id });
    },
    WAIT: async (_args, scope) => {
      signal = scope.signal;
      scope.progress('waiting');
      const count = await new Promise<number>((resolve) => releases.push(resolve));
      scope.progress('released');
      return answered(count, {
        data: (draft) => {
          draft.count = count;
        },
      });
    },
    WHO_ASKS: async () => {
      const handling = currentClient();
      await Promise.resolve();
      return { handling, later: currentClient() };
    },
    // Both ways a system has to say something: its scope's, and what any backend code calls
    ANNOUNCE: (_args, { tell, broadcast }) => {
      tell(LEDGER, { type: 'NOTE', text: 'told in the step' });
      broadcast(COUNTER, { type: 'COUNTED', text: 'broadcast in the step' });
      untypedTell(LEDGER, { type: 'NOTE', text: 'told' });
      untypedBroadcast(COUNTER, { type: 'COUNTED', text: 'broadcast' });
    },
  },
  states: {
    closed: { on: { OPEN: () => ({ at: 'open' }) } },
    open: { answers: { COUNT: (_args, { data }) => answered(data.count + 1, { data: { count: data.count + 1 } }) } },
  },
});

const ledger = netState<{}, Net['systems'][typeof LEDGER]['events']>()({
  on: {
    NOTE: ({ text }) => {
      order.push(text);
    },
  },
});

/** Asks the counter as the server does for a connection, and returns what leaves the ask */
function ask(name: string, asked: { args?: object; client?: string } = {}, onDone: (outcome: PortOutcome) => void = () => {}): () => void {
  return bus.ask({ to: COUNTER, name, args: {}, ...asked, onProgress: () => {}, onDone });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  releases = [];
  order = [];
  registry.registerPack({
    id: 'counter-pack',
    features: {
      counter: {
        system: {
          machine: counter,
          receives: ['OPEN', 'BUMP', 'ASK_BETWEEN', 'ASK_AND_LEAVE'],
          asks: { COUNT: [], READ: [], FIND: ['not-found'], WAIT: [], WHO_ASKS: [], ANNOUNCE: [] },
        },
        surface: { receives: ['COUNTED'] },
      },
      ledger: { system: { machine: ledger, receives: ['NOTE'] } },
    },
  });
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  await settle();
  takeSystemErrors();
});

afterEach(() => {
  bus.stop();
  registry.unregisterPack('counter-pack');
  takeSystemErrors();
});

describe('an ask of a system', () => {
  it('is answered by the handler that takes it, at once or later, with its data as the answer leaves it', async () => {
    expect(await untypedAsk(COUNTER, 'READ')).toEqual({ ok: true, value: 41 });
    const later = untypedAsk(COUNTER, 'WAIT');
    releases.shift()!(99);
    expect(await later).toEqual({ ok: true, value: 99 });
    expect(bus.read(COUNTER)?.data).toEqual({ count: 99 });
  });

  it('is refused with a kind to act on, a message to show and the detail beside them, and nothing is reported', async () => {
    expect(await untypedAsk(COUNTER, 'FIND', { id: 'counter-2' })).toEqual({
      ok: false,
      failure: { kind: 'not-found', message: 'There is no counter-2', id: 'counter-2' },
    });
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is unavailable where its state does not take it, the system answers no such ask, or none is running', async () => {
    const unavailable = (message: string) => ({ ok: false, failure: { kind: 'unavailable', message: expect.stringContaining(message) } });
    expect(await untypedAsk(COUNTER, 'COUNT')).toEqual(unavailable('does not take COUNT'));
    expect(await untypedAsk(COUNTER, 'SUM')).toEqual(unavailable('does not declare ask "SUM"'));
    expect(await untypedAsk('counter-pack/nobody', 'READ')).toEqual(unavailable('No "counter-pack/nobody" system is running'));
    untypedTell(COUNTER, { type: 'OPEN' });
    expect(await untypedAsk(COUNTER, 'COUNT')).toEqual({ ok: true, value: 42 });
  });

  it('hears what its handler says before the answer', async () => {
    const heard: unknown[] = [];
    const asking = untypedAsk(COUNTER, 'WAIT', {}, { heard: (update) => heard.push(update) });
    expect(heard).toEqual(['waiting']);
    releases.shift()!(7);
    heard.push(await asking);
    expect(heard).toEqual(['waiting', 'released', { ok: true, value: 7 }]);
  });

  it('stops being answered when whoever asked leaves, and hears nothing more', async () => {
    const heard: unknown[] = [];
    const leaving = new AbortController();
    const asking = untypedAsk(COUNTER, 'WAIT', {}, { signal: leaving.signal, heard: (update) => heard.push(update) });
    expect(signal.aborted).toBe(false);
    leaving.abort(new Error('the asker moved on'));
    await expect(asking).rejects.toThrow('the asker moved on');
    expect(signal.aborted).toBe(true);
    releases.shift()!(7);
    await settle();
    expect(heard).toEqual(['waiting']);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is one of several under way at once, each answered to whoever asked it', async () => {
    const answers: unknown[] = [];
    for (const client of ['window:1', 'window:2'])
      ask('WAIT', { client }, (outcome) => answers.push([client, outcome.ok && outcome.value]));
    const [first, second] = releases;
    second!(2);
    await settle();
    first!(1);
    await settle();
    expect(answers).toEqual([
      ['window:2', 2],
      ['window:1', 1],
    ]);
  });

  it('is handled as the connection it came on, which is there until the handler waits', async () => {
    const answers: unknown[] = [];
    ask('WHO_ASKS', { client: 'window:1' }, (outcome) => answers.push(outcome.ok && outcome.value));
    await settle();
    expect(answers).toEqual([{ handling: 'window:1', later: undefined }]);
    expect(await untypedAsk(COUNTER, 'WHO_ASKS')).toEqual({ ok: true, value: {} });
  });

  it('is not what telling does: a tell that names one runs nothing, and says to ask', async () => {
    untypedTell(COUNTER, { type: 'WAIT' });
    untypedTell(COUNTER, { type: 'WAIT' });
    await settle();
    expect(releases).toEqual([]);
    expect(takeSystemErrors()).toEqual([
      expect.objectContaining({ operation: 'tell', severity: 'diagnostic', message: expect.stringMatching(/^Told "WAIT" to .*Ask it/) }),
    ]);
  });
});

describe('the turn of an ask', () => {
  it('comes between what was told before it and what was told after', () => {
    untypedTell(COUNTER, { type: 'ASK_BETWEEN' });
    expect(order).toEqual(['read 42']);
    expect(bus.read(COUNTER)?.data).toEqual({ count: 43 });
  });

  it('does not come when whoever asked has left by then', () => {
    untypedTell(COUNTER, { type: 'ASK_AND_LEAVE' });
    expect(releases).toEqual([]);
  });

  it('ends with the answer, behind everything its handler said', () => {
    const stop = testRootEvents.onOutgoing(({ event }) => order.push(String(event.text)));
    ask('ANNOUNCE', {}, () => order.push('answered'));
    stop();
    expect(order.toSorted()).toEqual(['answered', 'broadcast', 'broadcast in the step', 'told', 'told in the step']);
    expect(order.at(-1)).toBe('answered');
  });
});

describe('an ask of a bus that stops', () => {
  it('is abandoned while it is answered, and unavailable while it waits its turn or once the bus has stopped', async () => {
    let waiting: Promise<unknown> | undefined;
    registry.registerPack({
      id: 'stopping-pack',
      features: {
        app: {
          commands: {
            // A command is handled in its turn, so what it asks waits behind it
            stop: {
              run: () => {
                waiting = untypedAsk(COUNTER, 'READ');
                bus.stop();
              },
            },
          },
        },
      },
    });
    const answering = untypedAsk(COUNTER, 'WAIT');
    expect(await untypedAsk('stopping-pack/app', 'stop')).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    registry.unregisterPack('stopping-pack');
    expect(await answering).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    expect(await waiting).toMatchObject({ ok: false, failure: { kind: 'unavailable' } });
    expect(await untypedAsk(COUNTER, 'READ')).toMatchObject({ ok: false, failure: { kind: 'unavailable' } });
  });
});
