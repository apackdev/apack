// All of the data is about to be replaced: the packs end what they are doing first, and nothing that was ended writes in what
// comes in its place, however long its code still runs. Until it is there, nothing new begins.
import { state } from '@apackdev/state';
import { transact, untypedCreate, untypedQuery, WriteAfterEndError } from '@apackdev/sdk/ears';
import { untypedAsk, untypedTell } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { resetTestData, startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import { testPack } from '@apackdev/host/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HOST_ENTITIES } from '../../src/app-state/index.ts';
import { createAppBus, HOST, type BackendBus } from '../../src/bus/index.ts';
import { hostPack } from '../../src/features/registration.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
startTestRuntime({ entityTypes: ['Memo'], rowRules: HOST_ENTITIES, packs: registry });

const DESK = 'memo/desk';
/** A feature of the app itself */
const OWN = 'host/developer';

let bus: BackendBus;
/** What the desk was told, in order */
let told: string[];
/** The scope of the last command that waits */
let scope: CommandScope;
/** Settles what a command or a cleanup waits for */
let goOn: () => void;

const waits = () => new Promise<void>((resolve) => void (goOn = resolve));
const write = (text: string) => transact(() => void untypedCreate('Memo', { text }));
const written = () =>
  untypedQuery
    .of('Memo')
    .all()
    .map(({ text }) => text);
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Lets go what waits, and answers what became of the write that comes after */
let after: PromiseWithResolvers<unknown>;
async function writesOn(text: string): Promise<void> {
  await waits();
  try {
    write(text);
    after.resolve('written');
  } catch (error) {
    after.resolve(error);
    throw error;
  }
}

const commands = {
  writesOn: ({ text }: { text: string }, given: CommandScope) => {
    scope = given;
    return writesOn(text);
  },
  asksOn: async () => {
    await waits();
    untypedTell(DESK, { type: 'KNOCK' });
    after.resolve(await untypedAsk('memo/shelf', 'open'));
  },
};

type DeskEvent = { type: 'LEAVE' } | { type: 'DATA_REPLACING' } | { type: 'DATA_REPLACED'; by: string } | { type: 'KNOCK' };
type DeskShape = { states: { working: {}; waiting: {} } };
let beginDeskWork: () => void | (() => Promise<void> | void);
const desk = state<DeskShape, DeskEvent>()({
  initial: 'working',
  states: {
    working: {
      setup: () => beginDeskWork(),
      on: {
        LEAVE: () => ({ at: 'waiting' as const }),
        DATA_REPLACING: () => (told.push('replacing'), { at: 'waiting' as const }),
      },
    },
    waiting: { on: { DATA_REPLACED: ({ by }) => (told.push(`replaced by ${by}`), { at: 'working' as const }) } },
  },
  on: { KNOCK: () => void told.push('knock') },
});

const replaced = () => untypedTell(HOST.bus, { type: 'DATA_REPLACED', by: 'restore' });
/** The rows of before go, as those of a backup come */
const replace = () => {
  resetTestData();
  replaced();
};

beforeEach(async () => {
  told = [];
  after = Promise.withResolvers();
  beginDeskWork = () => {};
  resetTestData();
  registry.registerPack(
    testPack({ id: 'memo', features: { desk: { system: desk }, shelf: { commands: { ...commands, open: () => 'opened' } } } }),
  );
  registry.registerPack(hostPack({ developer: { commands: { writesOn: { run: commands.writesOn }, open: { run: () => 'opened' } } } }));
  bus = createAppBus(registry).start();
  await settle();
});

afterEach(() => {
  bus.stop();
  registry.unregisterPack('memo');
  registry.unregisterPack('host');
  takeSystemErrors();
});

describe('what a pack is doing', () => {
  it('is told to its system, and waited for until what it was at has ended', async () => {
    const end = Promise.withResolvers<void>();
    beginDeskWork = () => () => end.promise.then(() => void told.push('ended'));
    bus.stop();
    bus = createAppBus(registry).start();
    await settle();

    const ended = bus.endWork().then(() => told.push('waited for'));
    await settle();
    expect(told).toEqual(['replacing']);
    end.resolve();
    await ended;
    replaced();
    expect(told).toEqual(['replacing', 'ended', 'waited for', 'replaced by restore']);
  });

  it('is stopped where it is a command, whoever asked is told so, and it writes nothing more', async () => {
    const answer = untypedAsk('memo/shelf', 'writesOn', { text: 'late' });
    await bus.endWork();
    expect(await answer).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    expect(scope.signal.aborted).toBe(true);

    replace();
    goOn();
    expect(await after.promise).toBeInstanceOf(WriteAfterEndError);
    expect(written()).toEqual([]);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('writes nothing more where whoever asked for it had left before', async () => {
    const leave = bus.ask({
      to: 'memo/shelf',
      name: 'writesOn',
      args: { text: 'late' },
      client: 'window:1',
      onProgress: () => {},
      onDone: () => {},
    });
    leave();
    await bus.endWork();
    replace();
    goOn();
    expect(await after.promise).toBeInstanceOf(WriteAfterEndError);
    expect(written()).toEqual([]);
  });

  it('asks and tells nothing more either', async () => {
    void untypedAsk('memo/shelf', 'asksOn');
    await bus.endWork();
    replace();
    goOn();
    expect(await after.promise).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
    expect(told).not.toContain('knock');
  });

  it('writes until its state was left and its cleanup has ended, and no more, whatever of it runs on', async () => {
    const [last, late] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    beginDeskWork = () => {
      beginDeskWork = () => {};
      void late.promise.then(() => write('late')).then(after.resolve, after.resolve);
      // As a run says that it was stopped: it is the work that writes, and the cleanup that waits for it
      const stopped = last.promise.then(() => write('last'));
      return () => stopped;
    };
    bus.stop();
    bus = createAppBus(registry).start();
    await settle();

    const ended = bus.endWork();
    last.resolve();
    await ended;
    expect(written()).toEqual(['last']);
    replace();
    late.resolve();
    expect(await after.promise).toBeInstanceOf(WriteAfterEndError);
    expect(written()).toEqual([]);
  });
});

it('nothing is asked of a pack until the data is there, and everything of the app itself', async () => {
  await bus.endWork();
  expect(await untypedAsk('memo/shelf', 'open')).toEqual({
    ok: false,
    failure: { kind: 'unavailable', message: "apack's data is being replaced. Try again when that's done." },
  });
  expect(await untypedAsk(OWN, 'open')).toEqual({ ok: true, value: 'opened' });
  replaced();
  expect(await untypedAsk('memo/shelf', 'open')).toEqual({ ok: true, value: 'opened' });
});

it('what the app itself is doing goes on, as the restore does that a window asked for', async () => {
  const answer = untypedAsk(OWN, 'writesOn', { text: 'restored' });
  await bus.endWork();
  replace();
  expect(scope.signal.aborted).toBe(false);
  goOn();
  expect(await answer).toEqual({ ok: true, value: undefined });
  expect(written()).toEqual(['restored']);
});

it('what a state leaves behind writes as ever while no data is replaced', async () => {
  beginDeskWork = () => {
    void writesOn('left behind');
    return () => {};
  };
  bus.stop();
  bus = createAppBus(registry).start();
  await settle();
  untypedTell(DESK, { type: 'LEAVE' });
  await settle();
  goOn();
  expect(await after.promise).toBe('written');
  expect(written()).toEqual(['left behind']);
});

it('what began afterwards writes as ever, and so does what a pack started and nothing ended', async () => {
  let hear = () => {};
  beginDeskWork = () => {
    // Given to whoever tells of something later on, such as a terminal's program
    hear = () => write('heard');
  };
  bus.stop();
  bus = createAppBus(registry).start();
  await settle();
  const heard = hear;
  await bus.endWork();
  replace();
  heard();
  const answer = untypedAsk('memo/shelf', 'writesOn', { text: 'new' });
  goOn();
  expect(await answer).toMatchObject({ ok: true });
  expect(written()).toEqual(['heard', 'new']);
});

it('a bus that has stopped, or not begun, has nothing to end', async () => {
  await bus.stop();
  await bus.endWork();
  await createAppBus(registry).endWork();
});
