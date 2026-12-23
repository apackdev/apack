// The Developer page's feature as the page, the CLI and a drive session ask it and follow it: what each ask answers, what it
// refuses, and what following its views shows. What each of them reads is the subject of the specs beside this one
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { resetTestData, startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../../src/app-state/index.ts';
import { createDeveloper } from '../../../src/features/index.ts';
import type { DataRows, SavedQuery } from '../../../src/features/developer/data.ts';
import type { LogPage } from '../../../src/features/developer/logs.ts';
import { runHostFeatures } from '../host-features.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ packs: registry, entityTypes: HOST_ENTITY_TYPES });

let host: ReturnType<typeof runHostFeatures>;
const collection = (name: string) => untypedCreate('Collection', { name }).id();
const names = () =>
  untypedQuery('Collection')
    .pick(['name'])
    .map(({ name }) => name);

beforeEach(() => {
  resetTestData();
  host = runHostFeatures(registry, { developer: createDeveloper(registry) });
  return () => host[Symbol.dispose]();
});

describe('code from the console', () => {
  const run = (kind: 'query' | 'transaction', code: string, more: object = {}) => host.ask('developer', 'runCode', { kind, code, ...more });

  it('answers with what it returned and how long it took', async () => {
    collection('Work');
    expect(await run('query', "return query('Collection').pick(['name'])")).toEqual({
      ok: true,
      value: { result: [{ id: expect.any(String), name: 'Work' }], count: 1, ms: expect.any(Number) },
    });
    expect(await run('transaction', "create('Collection', { name: 'Home' }); return 'done'")).toMatchObject({
      ok: true,
      value: { result: 'done' },
    });
    expect(names()).toEqual(['Work', 'Home']);
  });

  it("says what is wrong with the code in its own words, and reports nothing as the app's error", async () => {
    expect(await run('query', 'return nothing.here')).toEqual({
      ok: false,
      failure: { kind: 'code', message: expect.stringContaining('nothing is not defined') },
    });
    expect(await run('transaction', "create('Collection', { name: 'Lost' }); throw new Error('no')")).toMatchObject({
      ok: false,
      failure: { kind: 'code', message: expect.stringContaining('no') },
    });
    expect(names()).toEqual([]);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('writes nothing while the data is being replaced, and reads all the same', async () => {
    const write = "create('Collection', { name: 'Lost' })";
    const replacing = registry.claimAllPackOperations()!;
    expect(await run('transaction', write)).toMatchObject({ ok: false, failure: { kind: 'busy' } });
    expect(await run('query', "return query('Collection').count()")).toMatchObject({ ok: true, value: { result: 0 } });

    replacing.release();
    // Two at once, each its own, and neither of them left in the way of a backup
    expect(await Promise.all([run('transaction', write), run('transaction', write)])).toMatchObject([{ ok: true }, { ok: true }]);
    using next = registry.claimAllPackOperations();
    expect(next).not.toBeNull();
  });
});

it('shows a type its rows as they are written and deleted, and gives one whole', async () => {
  const followed = host.follow('developer', 'rows', { type: 'Collection', from: 0, count: 10 });
  const shown = () => (followed.last() as DataRows).rows.map(({ id }) => id);
  await vi.waitFor(() => expect(shown()).toEqual([]));

  const [work, home] = [collection('Work'), collection('Home')];
  await vi.waitFor(() => expect(shown()).toEqual([home, work]));

  const { value } = (await host.ask('developer', 'rowAsJson', { id: work })) as { value: string };
  expect(JSON.parse(value)).toMatchObject({ id: work, entityType: 'Collection', name: 'Work' });

  expect(await host.ask('developer', 'deleteRow', { id: work })).toEqual({ ok: true, value: true });
  await vi.waitFor(() => expect(shown()).toEqual([home]));
  expect(await host.ask('developer', 'deleteRow', { id: work })).toEqual({ ok: true, value: false });
  expect(await host.ask('developer', 'rowAsJson', { id: work })).toEqual({ ok: true, value: null });
  followed.stop();
});

it('keeps code under a name, and shows it where the saved ones are listed', async () => {
  const followed = host.follow('developer', 'savedQueries');
  const saved = await host.ask('developer', 'saveQuery', { name: 'All', kind: 'query', code: 'return 1' });
  await vi.waitFor(() =>
    expect(followed.last()).toEqual([
      { id: (saved as { value: string }).value, name: 'All', kind: 'query', code: 'return 1' } satisfies SavedQuery,
    ]),
  );
  followed.stop();
});

describe('a log', () => {
  let directory: string;
  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'developer-logs-'));
    vi.stubEnv('APACK_LOG_DIR', directory);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const log = (message: string) =>
    fs.appendFileSync(path.join(directory, 'app-events.log'), `${JSON.stringify({ level: 'info', message })}\n`);

  it('is followed as it grows, each asker of the same thing with the same reading, and says where it is', async () => {
    log('one');
    const followed = host.follow('developer', 'log', { log: 'app', limit: 10 });
    const beside = host.follow('developer', 'log', { limit: 10, log: 'app' });
    const messages = (of: typeof followed) => (of.last() as LogPage).lines.map(({ message }) => message);
    await vi.waitFor(() => expect(messages(followed)).toEqual(['one']));
    expect(followed.last()).toMatchObject({ file: path.join(directory, 'app-events.log'), total: 1 });

    log('two');
    await vi.waitFor(() =>
      expect([messages(followed), messages(beside)]).toEqual([
        ['two', 'one'],
        ['two', 'one'],
      ]),
    );
    expect(beside.last(), 'one reading for both').toBe(followed.last());
    followed.stop();
    beside.stop();
  });

  it('says so when the app keeps none', async () => {
    vi.stubEnv('APACK_LOG_DIR', undefined);
    const followed = host.follow('developer', 'log', { log: 'app', limit: 10 });
    await vi.waitFor(() =>
      expect(followed.updates).toEqual([{ ok: false, error: expect.stringContaining('APACK_LOG_DIR'), commit: expect.any(Number) }]),
    );
    followed.stop();
  });
});
