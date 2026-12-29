// What goes on when a backup is restored is ended before anything of the backup is put in place: nothing that began on the
// data from before writes into what was brought back. When a tool replaced the data already, it ends before the app takes that
// over. In the app as it is composed, with the pack it ships (npm run build:default-setup).
import { findAppDataPaths } from '@apackdev/host/database';
import type { FlowDocument } from '@apackdev/sdk/define';
import { untypedQuery } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import { createEarsEngine } from '@elmdb/ears';
import { openDatabase } from '@elmdb/ears/database';
import type { RunNodeId } from '@apackdev/sdk/services';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('restore-while-running', { shipping: true });

let app: App;
beforeEach(async () => {
  app = await startApp();
});
afterEach(() => app.stop());

/** A flow of one step that runs `code`, as a person would start it */
const flowOf = (code: string) =>
  ({
    id: 'flow',
    label: 'Goes on',
    triggers: [{ id: 'start', on: { event: 'rang' }, steps: [{ id: 'step', type: 'action', code }] }],
  }) satisfies FlowDocument & { id: string };

async function runNow(code: string): Promise<RunNodeId> {
  const outcome = await untypedAsk('default-setup/flows', 'runNow', { flow: flowOf(code), trigger: 'start', payload: {} });
  if (!outcome.ok) throw new Error(outcome.failure.message);
  return outcome.value as RunNodeId;
}

/** Lets a script wait for the case, and the case for the script */
function handedToScripts<T extends object>(given: T): T {
  Object.assign(globalThis, { handed: given });
  onTestFinished(() => void Reflect.deleteProperty(globalThis, 'handed'));
  return given;
}

/** Writes rows for as long as nobody stops it, and longer: it doesn't look at its `signal` */
const WRITES_ON = `
  while (true) {
    await new Promise((resolve) => setImmediate(resolve));
    services.data.create('Script', { kind: 'action', label: 'Late', category: '', params: {}, code: '' });
    handed.written += 1;
  }`;

const labels = () =>
  untypedQuery
    .of('Script')
    .all()
    .map(({ label }) => label);

/** Lets whatever still runs have its turn, many times over */
async function goOn(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

it('a flow has ended by the time the backup is there, whose data it writes nothing in, and the next one runs', async () => {
  const backup = await app.services.appData.exportBackup(dataDir, { name: 'during-a-flow' });
  const seen = handedToScripts({ written: 0 });
  const run = await runNow(WRITES_ON);
  await vi.waitFor(() => expect(seen.written).toBeGreaterThan(3));

  await app.services.appData.importBackup(backup);
  await goOn();

  expect(labels()).toEqual([]);
  expect(app.services.runHistory.get(run)).toMatchObject({ status: 'stopped' });
  const next = await runNow('return 1;');
  await vi.waitFor(() => expect(app.services.runHistory.get(next)).toMatchObject({ status: 'completed' }));
});

it('a script that the person runs is stopped, which they are told, and writes nothing in what was restored', async () => {
  const backup = await app.services.appData.exportBackup(dataDir, { name: 'during-a-script' });
  const seen = handedToScripts({ written: 0 });
  const script = { kind: 'action', label: 'By hand', category: '', params: { type: 'object', properties: {} }, code: WRITES_ON };
  const answer = untypedAsk('default-setup/scripts', 'run', { script, params: {} });
  await vi.waitFor(() => expect(seen.written).toBeGreaterThan(3));

  await app.services.appData.importBackup(backup);
  await goOn();

  expect(await answer).toMatchObject({ ok: false, failure: { kind: 'abandoned' } });
  expect(labels()).toEqual([]);
});

/** Empties both databases as `apack db reset` does from its own process, the app's own last, which is what the app hears */
function resetByATool(): void {
  const { database, runHistory } = findAppDataPaths(dataDir);
  for (const path of [runHistory, database]) {
    const engine = createEarsEngine({ database: openDatabase({ path }) });
    engine.admin.clear();
    engine.admin.close();
  }
}

it('a flow has ended by the time the app takes over what a tool reset, and the next one runs', async () => {
  const pages = () => untypedQuery.of('Document').count();
  await vi.waitFor(() => expect(pages()).toBeGreaterThan(0));
  const shipped = pages();
  const seen = handedToScripts({ written: 0 });
  await runNow(WRITES_ON);
  await vi.waitFor(() => expect(seen.written).toBeGreaterThan(3));

  const startedOver = new Promise<void>((resolve) => {
    onTestFinished(rootEvents.onSystemSend(({ event }) => void (event.type === 'DATA_REPLACED' && resolve())));
  });
  resetByATool();
  await startedOver;
  await goOn();

  expect(pages()).toBe(shipped);
  expect(labels()).toEqual([]);
  expect(app.services.runHistory.findRuns()).toEqual([]);
  const next = await runNow('return 1;');
  await vi.waitFor(() => expect(app.services.runHistory.get(next)).toMatchObject({ status: 'completed' }));
});
