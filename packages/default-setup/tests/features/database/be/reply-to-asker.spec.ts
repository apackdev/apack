// What the Database surface asks its system: a query's result is its answer, for the window that ran it alone, and what
// changes the data is refused while another change of it is under way.
import { describe, expect, it } from 'vitest';
import { mockService, startApp } from '@apackdev/testing/harness';
import { AppDataBusyError, UnknownBackupDatabasesError } from '@apackdev/sdk/services';

/** The connection the window that asks is on */
const WINDOW = 'c-window';

describe('a query run by a surface', () => {
  const window = { client: WINDOW };

  it('is answered to the window that asked', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'EXECUTE_QUERY', code: 'return 1 + 1' }, window)).toMatchObject({
      ok: true,
      value: { result: 2 },
    });
  });

  it('answers a failing query with why', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'EXECUTE_QUERY', code: 'return nope' }, window)).toMatchObject({
      ok: false,
      failure: { kind: 'failed' },
    });
  });

  /** The handler is `async` on a state with no re-entry guard, so the second is taken while the first is still awaiting */
  it('answers two overlapping queries each to its own ask', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    const [first, second] = await Promise.all([
      app.ask('database', { type: 'EXECUTE_QUERY', code: 'return "first"' }, window),
      app.ask('database', { type: 'EXECUTE_QUERY', code: 'return "second"' }, window),
    ]);
    expect(first).toMatchObject({ ok: true, value: { result: 'first' } });
    expect(second).toMatchObject({ ok: true, value: { result: 'second' } });
  });

  /**
   * The schema is fetched, and only the window that ran a transaction asks for it again.
   *
   * It walks the whole store, so it is no view a commit should re-run, and a transaction tells nobody else: another
   * window shows the schema it last asked for until it asks again.
   */
  it('answers a transaction to its asker alone', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 1' }, window)).toMatchObject({ ok: true });
    await app.settle();
    expect(app.emitted('database'), 'nothing broadcast to the other windows').toEqual([]);
  });
});

describe('replacing the data', () => {
  const window = { client: WINDOW };

  it('answers the window that imported, and tells every window the data was replaced', async () => {
    mockService('appData', { importBackup: async () => ({ databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] }) });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window)).toEqual({
      ok: true,
      value: { message: 'Import successful. Please restart the brain manually.' },
    });
    expect(app.emitted('database')).toContainEqual({ type: 'DATABASE_REPLACED' });
  });

  // The user decides whether to import it without them, so the stores reach the window as data, not as wording
  it("refuses a newer apack's backup naming the stores it holds that this one doesn't", async () => {
    mockService('appData', {
      importBackup: async () => {
        throw new UnknownBackupDatabasesError(['searchIndex']);
      },
    });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window)).toMatchObject({
      ok: false,
      failure: { kind: 'unknown-databases', unknownDatabases: ['searchIndex'] },
    });
    expect(app.emitted('database'), 'nothing was replaced').not.toContainEqual({ type: 'DATABASE_REPLACED' });
  });

  it('refuses concurrent import, reset, and transaction asks while an import is in progress and releases when done', async () => {
    let releaseImport!: () => void;
    let importCalls = 0;
    let resetCalls = 0;
    mockService('appData', {
      importBackup: () => {
        importCalls++;
        return new Promise((resolve) => {
          releaseImport = () => resolve({ databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] });
        });
      },
      reset: async () => {
        resetCalls++;
      },
    });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    const firstImport = app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window);
    const [secondImport, concurrentReset, concurrentTx] = await Promise.all([
      app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/2' }, window),
      app.ask('database', { type: 'RESET_DATABASE' }, window),
      app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 1' }, window),
    ]);

    expect(secondImport).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentReset).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentTx).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(importCalls).toBe(1);
    expect(resetCalls).toBe(0);

    releaseImport();
    expect(await firstImport).toMatchObject({ ok: true });

    // Once released, a subsequent reset and transaction proceed cleanly
    expect(await app.ask('database', { type: 'RESET_DATABASE' }, window)).toMatchObject({ ok: true });
    expect(resetCalls).toBe(1);
    expect(await app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 42' }, window)).toMatchObject({
      ok: true,
      value: { result: 42 },
    });
  });

  it('releases the exclusive guard when an import fails and maps AppDataBusyError to busy refusal', async () => {
    let shouldFail = true;
    mockService('appData', {
      importBackup: async () => {
        if (shouldFail) throw new AppDataBusyError('Another host operation is running.');
        return { databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] };
      },
    });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window)).toMatchObject({
      ok: false,
      failure: { kind: 'busy', message: 'Another host operation is running.' },
    });

    shouldFail = false;
    expect(await app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window)).toMatchObject({ ok: true });
  });

  it('refuses concurrent mutating asks while a reset is in progress', async () => {
    let releaseReset!: () => void;
    let importCalls = 0;
    mockService('appData', {
      reset: () =>
        new Promise<void>((resolve) => {
          releaseReset = resolve;
        }),
      importBackup: async () => {
        importCalls++;
        return { databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] };
      },
    });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    const firstReset = app.ask('database', { type: 'RESET_DATABASE' }, window);
    const [secondReset, concurrentImport, concurrentTx] = await Promise.all([
      app.ask('database', { type: 'RESET_DATABASE' }, window),
      app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window),
      app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 1' }, window),
    ]);

    expect(secondReset).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentImport).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentTx).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(importCalls).toBe(0);

    releaseReset();
    expect(await firstReset).toMatchObject({ ok: true });
  });

  it('refuses concurrent reset, import, and transaction while a transaction is running', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    const firstTx = app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return "done"' }, window);
    const [secondTx, concurrentImport, concurrentReset] = await Promise.all([
      app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 2' }, window),
      app.ask('database', { type: 'IMPORT_DATABASE', path: '/backups/1' }, window),
      app.ask('database', { type: 'RESET_DATABASE' }, window),
    ]);

    expect(secondTx).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentImport).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(concurrentReset).toMatchObject({ ok: false, failure: { kind: 'busy' } });

    expect(await firstTx).toMatchObject({ ok: true, value: { result: 'done' } });
    expect(await app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 2' }, window)).toMatchObject({
      ok: true,
      value: { result: 2 },
    });
  });

  it('releases the exclusive guard after a failing transaction or reset', async () => {
    let failReset = true;
    mockService('appData', {
      reset: async () => {
        if (failReset) throw new AppDataBusyError('Another host reset is running.');
      },
    });
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'throw new Error("tx boom")' }, window)).toMatchObject({
      ok: false,
      failure: { kind: 'failed' },
    });
    expect(await app.ask('database', { type: 'EXECUTE_TRANSACTION', code: 'return 7' }, window)).toMatchObject({
      ok: true,
      value: { result: 7 },
    });

    expect(await app.ask('database', { type: 'RESET_DATABASE' }, window)).toMatchObject({
      ok: false,
      failure: { kind: 'busy', message: 'Another host reset is running.' },
    });
    failReset = false;
    expect(await app.ask('database', { type: 'RESET_DATABASE' }, window)).toMatchObject({ ok: true });
  });
});

describe('generating a query', () => {
  it('refuses an empty prompt to the window that asked', async () => {
    const app = await startApp({ systems: ['database'] });
    await app.connect();

    expect(await app.ask('database', { type: 'GENERATE_AI_QUERY', prompt: '  ' }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'invalid', message: 'Please provide a valid prompt' },
    });
  });
});
