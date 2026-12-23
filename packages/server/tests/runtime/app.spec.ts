// The app as one object: what a start that fails says and leaves behind, and what stopping it does. What it starts is
// the subject of the other specs here.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { state } from '@apackdev/state';
import { _isHostBound } from '@apackdev/sdk/runtime';
import { _getLmdbPath, _getRunHistoryPath } from '@apackdev/sdk/utils';
import type { EarsDatabase } from '@elmdb/ears';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

// The databases the app opened, which a start that fails never hands over. They are the real ones
const opened = vi.hoisted(() => [] as EarsDatabase[]);
vi.mock('@apackdev/host/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apackdev/host/database')>();
  return {
    ...actual,
    openDatabaseStore: (...args: Parameters<typeof actual.openDatabaseStore>) => {
      const store = actual.openDatabaseStore(...args);
      opened.push(store.database);
      return store;
    },
    openRunHistory: (...args: Parameters<typeof actual.openRunHistory>) => {
      const history = actual.openRunHistory(...args);
      opened.push(history.database);
      return history;
    },
  };
});

useDataDir('app');
const { log } = console;
afterEach(() => void opened.splice(0));

/** What the process holds of an app: its open databases, the bound host and the console it took over */
const held = () => ({
  open: opened.filter((database) => database.isOpen).length,
  bound: _isHostBound(),
  console: console.log !== log,
});
const NOTHING = { open: 0, bound: false, console: false };

describe('a start that fails', () => {
  it("says why when the app's database can't be opened, and leaves the file and the process as they were", async () => {
    const file = path.join(_getLmdbPath(), 'data.mdb');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'something else '.repeat(1000));

    await expect(startApp()).rejects.toThrow(/data\.mdb isn't a file this LMDB reads/);

    expect(held()).toEqual(NOTHING);
    expect(fs.readFileSync(file, 'utf8')).toBe('something else '.repeat(1000));
    fs.rmSync(path.dirname(file), { recursive: true });
  });

  it('closes what it had opened by then, and the next start works', async () => {
    // The app's database opens, and the run history's can't
    fs.mkdirSync(path.dirname(_getRunHistoryPath()), { recursive: true });
    fs.writeFileSync(_getRunHistoryPath(), 'a file where the directory goes');

    await expect(startApp()).rejects.toThrow(/exists/);

    expect(opened).toHaveLength(1);
    expect(held()).toEqual(NOTHING);

    fs.rmSync(_getRunHistoryPath());
    await using app = await startApp();
    expect(app.bus.status).toBe('awaitingClient');
    expect(held()).toEqual({ open: 2, bound: true, console: true });
  });
});

/** Adds a pack with a running system to `app`, saying in `said` when each of its parts stops and whether the data was open then */
function runPack(app: App, said: string[]): void {
  const data = () => (app.database.isOpen && app.runHistory.database.isOpen ? 'open' : 'closed');
  const receives = ['PING'];
  const declaration = {
    id: 'memo',
    eventContracts: { memos: { system: { incoming: receives, outgoing: [] } } },
    features: { memos: { description: 'Feature declaration fixture.' } },
  };
  app.packs.catalog.setNative([...app.packs.catalog.getSnapshot().native, declaration]);
  const machine = state<{}, { type: 'PING' }>()({ setup: () => () => void said.push(`its system stopped, data ${data()}`) });
  app.packs.registerPack({ id: 'memo', features: { memos: { system: { machine: machine as never, receives } } } });
  app.packs.registerShutdownHook(() => said.push(`its onShutdown ran, data ${data()}`), 'memo');
  app.bus.send({ type: 'ACTIVATE_PACK', packId: 'memo', systemIds: ['memo/memos'] });
  expect(app.bus.getSystem('memo/memos')).toBeDefined();
}

describe('stopping the app', () => {
  it('stops the systems, then the packs, and closes the data after them, once', async () => {
    await using app = await startApp();
    const said: string[] = [];
    runPack(app, said);

    await app.stop();
    await app.stop();

    expect(said).toEqual(['its system stopped, data open', 'its onShutdown ran, data open']);
    expect(held()).toEqual(NOTHING);
  });

  it("stops the rest when one part fails to, and says which didn't", async () => {
    await using app = await startApp();
    const logged: string[] = [];
    const stopHearing = rootEvents.onLog(({ level, message }) => {
      if (level === 'error') logged.push(message);
    });
    const close = vi.spyOn(app.runHistory.database, 'close').mockImplementation(() => {
      throw new Error('the disk is gone');
    });

    await app.stop();

    expect(logged).toEqual([expect.stringMatching(/Stopping the run history failed .*the disk is gone/s)]);
    expect(held()).toEqual({ ...NOTHING, open: 1 });
    expect(app.database.isOpen).toBe(false);
    stopHearing();
    close.mockRestore();
    app.runHistory.database.close();
  });
});
