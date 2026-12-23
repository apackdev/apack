// The app's start binds the app the SDK reaches: its root event bus, its version, the engine, the registered packs and
// the host services over the databases it opened
import * as fs from 'node:fs';
import * as path from 'node:path';
import { boundEars } from '@apackdev/sdk/ears';
import { getAppVersion } from '@apackdev/sdk/env';
import { untypedTell } from '@apackdev/sdk/events';
import { boundHost } from '@apackdev/sdk/runtime/internals';
import { createActionEmitter, repository } from '@apackdev/sdk/services';
import { state } from '@apackdev/state';
import { afterAll, describe, expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('bound-runtime');
const app = await startApp();
afterAll(() => app.stop());
const { engine, packs, services } = app;
/** The app version the start binds: the root package.json's */
const APP_VERSION: string = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '..', 'package.json'), 'utf8')).version;

describe('the bound app', () => {
  it("is the API's bus and version, and the engine it created, bound", () => {
    expect(boundHost().transport.rootEvents).toBe(rootEvents);
    expect(getAppVersion()).toBe(APP_VERSION);
    expect(boundHost().ears).toBe(engine);
    expect(boundHost().packs).toBe(packs);
    expect(boundHost().services).toBe(services);
    expect(boundEars()).toBe(engine);
    // The repositories are the registered packs': none is registered here, so a read names the one asked for
    expect(() => repository.boundQueries).toThrow('"boundQueries" is not registered');
  });

  it('has the host services over the opened store', async () => {
    expect(services.runHistory.findRuns()).toEqual([]);
    expect(services.secrets.status().protection).toBeDefined();
    expect(services.secrets.list()).toEqual([]);
    await expect(services.appData.readBackupSummary(dataDir)).resolves.toBeNull();
    await expect(services.inference.generateText({ model: 'openai:gpt-5', prompt: 'hi' })).rejects.toThrow(/key/i);
  });

  it("reads the registered packs' services and systems", () => {
    packs.catalog.setNative([
      ...packs.catalog.getSnapshot().native,
      {
        id: 'bound-pack',
        eventContracts: { memos: { system: { incoming: ['PING'], outgoing: [] } } },
        services: { memoService: 'fixtures/services.ts#memoService' },
        features: { memos: { description: 'Feature declaration fixture.' } },
      },
    ]);
    const memoService = { ping: () => 'pong' };
    packs.registerPack({
      id: 'bound-pack',
      features: { memos: { system: { machine: {} as never, receives: ['PING'] } } },
      services: { memoService },
    });
    const incoming: unknown[] = [];
    const stop = rootEvents.onSystemSend((event) => {
      incoming.push(event);
    });
    try {
      expect(boundHost().packs.getRegisteredServices().memoService).toBe(memoService);
      createActionEmitter().tell('bound-pack/memos', { type: 'PING' });
      untypedTell('bound-pack/memos', { type: 'PING' });
    } finally {
      stop();
      packs.unregisterPack('bound-pack');
    }
    expect(incoming).toEqual([
      { to: 'bound-pack/memos', call: expect.any(String), event: { type: 'PING' } },
      { to: 'bound-pack/memos', call: expect.any(String), event: { type: 'PING' } },
    ]);
  });

  it('tells what needs the person from the systems of the bus it runs', async () => {
    const receives = ['RING'];
    packs.catalog.setNative([
      ...packs.catalog.getSnapshot().native,
      {
        id: 'door-pack',
        eventContracts: { bell: { system: { incoming: receives, outgoing: [] } } },
        features: { bell: { description: 'Feature declaration fixture.' } },
      },
    ]);
    const machine = state<{ data: { rings: number } }, { type: 'RING' }>()({
      data: { rings: 0 },
      on: { RING: (_event, { data }) => ({ data: { rings: data.rings + 1 } }) },
    });
    packs.registerPack({
      id: 'door-pack',
      features: {
        bell: {
          system: { machine: machine as never, receives },
          views: { attention: ({ data }: { data: { rings: number } }) => data.rings },
        },
      },
    });
    const systemIds = packs.getRegisteredPackSystemIds('door-pack');
    app.bus.send({ type: 'ACTIVATE_PACK', packId: 'door-pack', systemIds });
    const heard: unknown[] = [];
    const settled = async () => {
      await engine.admin.watchesSettled();
      await new Promise((resolve) => setImmediate(resolve));
    };
    const following = app.views.watch({ ref: 'door-pack/bell', view: 'attention' }, (update) => heard.push(update.ok && update.value));
    try {
      await settled();
      app.bus.getSystem('door-pack/bell')!.send({ type: 'RING' });
      await settled();
      expect(heard).toEqual([0, 1]);
    } finally {
      following.stop();
      app.bus.send({ type: 'TEARDOWN_PACK', packId: 'door-pack', systemIds });
      packs.unregisterPack('door-pack');
    }
  });
});
