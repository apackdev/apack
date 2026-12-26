// The app as one object: what a start that fails says and leaves behind, and what stopping it does. What it starts is
// the subject of the other specs here.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { state } from '@apackdev/state';
import { isEarsError, transact, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { resolveAppEnvironment, _getDatabasePath } from '@apackdev/sdk/utils';
import { reportError } from '@apackdev/sdk/events';
import type { OpenStore } from '@apackdev/host/database';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

// The databases the app opened, which a start that fails never hands over. They are the real ones
const opened = vi.hoisted(() => [] as OpenStore[]);
/** Why the run history can't be opened, when a case says so */
const runHistory = vi.hoisted(() => ({ refusal: undefined as Error | undefined }));
vi.mock('@apackdev/host/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apackdev/host/database')>();
  return {
    ...actual,
    openDatabaseStore: (...args: Parameters<typeof actual.openDatabaseStore>) => {
      const store = actual.openDatabaseStore(...args);
      opened.push(store);
      return store;
    },
    openRunHistory: (...args: Parameters<typeof actual.openRunHistory>) => {
      if (runHistory.refusal) throw runHistory.refusal;
      const history = actual.openRunHistory(...args);
      opened.push(history);
      return history;
    },
  };
});

useDataDir('app');
const { log } = console;
afterEach(() => void opened.splice(0));

function isOpen(store: OpenStore): boolean {
  try {
    store.engine.lastCommit();
    return true;
  } catch (error) {
    if (isEarsError(error) && error.code === 'CLOSED') return false;
    throw error;
  }
}

/** What the process holds of an app: its open databases, and the console it took over */
const held = () => ({ open: opened.filter(isOpen).length, console: console.log !== log });
const NOTHING = { open: 0, console: false };

describe('a start that fails', () => {
  it("says why when the app's database can't be opened, and leaves the file and the process as they were", async () => {
    const file = path.join(_getDatabasePath(), 'data');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'something else '.repeat(1000));

    await expect(startApp()).rejects.toThrow('not a valid database');

    expect(held()).toEqual(NOTHING);
    expect(fs.readFileSync(file, 'utf8')).toBe('something else '.repeat(1000));
    fs.rmSync(path.dirname(file), { recursive: true });
  });

  it.each([
    {
      cannot: 'open the run history',
      databases: 1,
      says: 'the disk is full',
      prevent: () => {
        runHistory.refusal = new Error('the disk is full');
        return () => void (runHistory.refusal = undefined);
      },
    },
    {
      cannot: 'read the installed packs',
      databases: 2,
      says: /exists|not a directory/,
      prevent: () => {
        const { packsDir } = resolveAppEnvironment();
        fs.rmSync(packsDir, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(packsDir), { recursive: true });
        fs.writeFileSync(packsDir, 'a file where the directory goes');
        return () => fs.rmSync(packsDir);
      },
    },
  ])('closes what it had opened when it cannot $cannot, and the next start works', async ({ prevent, says, databases }) => {
    const allow = prevent();
    await expect(startApp()).rejects.toThrow(says).finally(allow);

    expect(opened).toHaveLength(databases);
    expect(held()).toEqual(NOTHING);

    await using app = await startApp();
    expect(app.bus.status).toBe('awaitingClient');
    expect(held()).toEqual({ open: 2, console: true });
  });
});

type Ending = () => void | Promise<void>;

/** Adds a pack with a running system to `app`: what the system's cleanup does, and the pack's `onShutdown` */
function runPack(app: App, cleanup: Ending, onShutdown: Ending = () => {}): void {
  const system = state<{}, { type: 'PING' }>()({ setup: () => cleanup });
  app.packs.registerPack(testPack({ id: 'memo', features: { memos: { system } }, onShutdown }));
  app.bus.send({ type: 'ACTIVATE_PACK', packId: 'memo', systemIds: ['memo/memos'] });
  expect(app.bus.getSystem('memo/memos')).toBeDefined();
}

const writeInATurn = async (id: string) => {
  await new Promise((resolve) => setImmediate(resolve));
  transact(() => untypedCreate('SavedQuery', { id: `SavedQuery-${id}`, name: id, kind: 'query', code: '' }));
};

/** The errors logged until the test ends, each with why */
function errorsLogged(): Array<{ message: string; why: unknown }> {
  const logged: Array<{ message: string; why: unknown }> = [];
  const stopHearing = rootEvents.onLog(({ level, message, meta }) => {
    if (level === 'error') logged.push({ message, why: (meta?.error as Error | undefined)?.message });
  });
  onTestFinished(() => void stopHearing());
  return logged;
}

describe('stopping the app', () => {
  it('stops the systems, then the packs, and closes the data after them, once', async () => {
    await using app = await startApp();
    const said: string[] = [];
    const data = () => (isOpen(app.data) && isOpen(app.runHistory) ? 'open' : 'closed');
    runPack(
      app,
      () => void said.push(`its system stopped, data ${data()}`),
      () => void said.push(`its onShutdown ran, data ${data()}`),
    );

    await app.stop();
    await app.stop();

    expect(said).toEqual(['its system stopped, data open', 'its onShutdown ran, data open']);
    expect(held()).toEqual(NOTHING);
  });

  it('waits for what a system and its pack still write then, and closes the data after that', async () => {
    const app = await startApp();
    runPack(
      app,
      () => writeInATurn('its-system'),
      () => writeInATurn('its-pack'),
    );

    await app.stop();

    expect(held()).toEqual(NOTHING);
    await using _again = await startApp();
    expect(untypedQuery.of('SavedQuery').ids().toSorted()).toEqual(['SavedQuery-its-pack', 'SavedQuery-its-system']);
  });

  it('gives up on one that never ends and does nothing, says so, and closes the data', async () => {
    await using app = await startApp();
    const logged = errorsLogged();
    runPack(app, () => new Promise(() => {}));

    await app.stop();

    expect(logged).toEqual([
      { message: 'Stopping the packs failed', why: expect.stringMatching(/^One of the packs didn't answer, and did no work for 3s/) },
    ]);
    expect(held()).toEqual(NOTHING);
  });

  it('waits for nothing when it has to stop now, as a process that ends does', async () => {
    await using app = await startApp();
    const said: string[] = [];
    runPack(app, async () => {
      said.push('its system was told');
      await writeInATurn('too-late').catch(() => said.push('its write was refused'));
    });

    app.stopNow();

    expect(said).toEqual(['its system was told']);
    expect(held()).toEqual(NOTHING);
    await app.stop();
    expect(said).toEqual(['its system was told', 'its write was refused']);
  });

  it('lets what still runs after it report that it failed, and refuses what it writes', async () => {
    const app = await startApp();
    await app.stop();

    expect(() => reportError({ error: new Error('its work was cut short'), source: 'memo' })).not.toThrow();
    expect(() => transact(() => untypedCreate('SavedQuery', { name: 'late', kind: 'query', code: '' }))).toThrow('is closed');
  });

  it("stops the rest when one part fails to, and says which didn't", async () => {
    await using app = await startApp();
    const logged = errorsLogged();
    const close = vi.spyOn(app.runHistory, 'close').mockImplementation(() => {
      throw new Error('the disk is gone');
    });

    await app.stop();

    expect(logged).toEqual([{ message: 'Stopping the run history failed', why: 'the disk is gone' }]);
    expect(held()).toEqual({ ...NOTHING, open: 1 });
    expect(isOpen(app.data)).toBe(false);
    close.mockRestore();
    app.runHistory.close();
  });
});
