// Resetting the app (services.appData.reset()) leaves it as a fresh boot does: an onboarded app whose settings and
// flows were changed comes back with default settings, the shipped pack's written flows and the migrations applied
// (its data at the app version, nothing pending; tests/services/host-runtime.spec.ts in @apackdev/host shows the reset's
// order). Runs the shipped pack's built runtime (npm run build:default-setup).
import { appState } from '@apackdev/host/app-state';
import { HOST } from '@apackdev/host/bus';
import { transact, untypedQuery } from '@apackdev/sdk/ears';
import { getAppVersion } from '@apackdev/sdk/env';
import { flowRepository } from '@apackdev/sdk/repositories';
import type { EARS } from '@elmdb/ears';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('app-reset', { shipping: true });

let app: App;
beforeEach(async () => {
  app = await startApp();
});
afterEach(() => app.stop());

/** What the user changed from the defaults — the whole of what a reset has to undo */
const storedSettings = () => app.services.settings.getOverrides();

/** The flows' ids and labels, sorted */
const flows = () =>
  (untypedQuery('Flow').pickAll() as Array<{ id: EARS.EntityId; label?: string }>)
    .map(({ id, label }) => ({ id, label }))
    .sort((a, b) => a.id.localeCompare(b.id));

describe('services.appData.reset()', () => {
  it('leaves an onboarded app with default settings, written flows and migrations applied', async () => {
    const { services } = app;
    const fresh = { settings: storedSettings(), flows: flows() };
    // The start applied flows, and its data is at the app version
    expect(fresh.flows.length).toBeGreaterThan(0);
    expect(appState.get()).toMatchObject({ hasOnboarded: false, version: getAppVersion() });

    // The user onboards, changes settings and deletes a flow; the data records an older version
    services.onboarding.complete();
    transact(() => {
      appState.update({ version: '0.0.1' });
      services.settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada');
    });
    expect(storedSettings()).not.toEqual(fresh.settings);
    const [deleted] = fresh.flows;
    transact(() => flowRepository.deleteFlow(deleted.id, { allowRoot: true }));
    expect(flows()).not.toContainEqual(deleted);

    await services.appData.reset();

    expect(flows()).toEqual(fresh.flows);
    expect(storedSettings()).toEqual(fresh.settings);
    expect(appState.get()).toMatchObject({ hasOnboarded: false, version: getAppVersion() });
    expect(services.onboarding.isComplete()).toBe(false);
  });

  // What a system holds of the rows that are gone, and what each window shows of them, goes with this
  it('tells the bus that every row was replaced', async () => {
    const announced: string[] = [];
    const stop = rootEvents.onSystemSend((message) => {
      if (message.event.type === 'DATA_REPLACED') announced.push(message.to);
    });

    await app.services.appData.reset();
    stop();

    expect(announced).toEqual([HOST.bus]);
  });
});

it('brings back with a backup that the first setup was not done, and lets the flows wait for a restart', async () => {
  const { bus, services } = app;
  const backup = await services.appData.exportBackup(dataDir, { name: 'before-the-setup' });
  services.onboarding.complete();

  await services.appData.importBackup(backup);

  expect(services.onboarding.isComplete()).toBe(false);
  const brain = bus.getSystem('default-setup/brain')!;
  expect(brain.read()?.at).toBe('stopped');
  brain.send({ type: 'START_BRAIN' });
  expect(brain.read()?.at).toMatch(/^running/);
});
