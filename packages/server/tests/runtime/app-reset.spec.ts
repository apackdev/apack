// Resetting the app (services.appData.reset()) leaves it as a fresh boot does: an onboarded app whose settings and
// pages were changed comes back with default settings, the pages the shipped pack brings and the migrations applied
// (its data at the app version, nothing pending; tests/services/host-runtime.spec.ts in @apackdev/host shows the reset's
// order). Runs the shipped pack's built runtime (npm run build:default-setup).
import { appState } from '@apackdev/host/app-state';
import { HOST } from '@apackdev/host/bus';
import { transact, untypedQuery, untypedWrite } from '@apackdev/sdk/ears';
import { getAppVersion } from '@apackdev/sdk/env';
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

/** The pages' ids and titles, sorted */
const pages = () =>
  (untypedQuery('Document').pickAll() as Array<{ id: EARS.EntityId; title?: string }>)
    .map(({ id, title }) => ({ id, title }))
    .sort((a, b) => a.id.localeCompare(b.id));

describe('services.appData.reset()', () => {
  it('leaves an onboarded app with default settings, the pages of its pack and migrations applied', async () => {
    const { services } = app;
    // The start brings the pages once they are read, and its data is at the app version
    await expect.poll(pages).not.toEqual([]);
    const fresh = { settings: storedSettings(), pages: pages() };
    expect(appState.get()).toMatchObject({ hasOnboarded: false, version: getAppVersion() });

    // The user onboards, changes settings and deletes a page; the data records an older version
    services.onboarding.complete();
    transact(() => {
      appState.update({ version: '0.0.1' });
      services.settings.set({ kind: 'app' }, ['personal', 'name'], 'Ada');
    });
    expect(storedSettings()).not.toEqual(fresh.settings);
    const [deleted] = fresh.pages;
    transact(() => untypedWrite(deleted.id).destroy());
    expect(pages()).not.toContainEqual(deleted);

    await services.appData.reset();

    await expect.poll(pages).toEqual(fresh.pages);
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

it('goes on with an unfinished onboarding from where a restored backup has it', async () => {
  const { bus, services } = app;
  const opened: unknown[] = [];
  const unsubscribe = rootEvents.onOutgoing(({ to, event }) => {
    if (to === 'default-setup/threads' && event.type === 'SHOW_THREAD') opened.push(event);
  });
  const threadId = () => untypedQuery.all().withRole('assistant_birth').ids()[0];
  const context = () => threadId() && untypedQuery.ids(threadId()).pickOne(['context'])?.context;
  // A window has loaded the pack's frontend
  const clientReady = () => bus.send({ type: 'PACK_CLIENT_CONNECTED', packId: 'default-setup' });
  try {
    rootEvents.emitConnected();
    clientReady();
    await expect.poll(() => opened.length).toBe(1);
    const id = threadId();
    expect(id).toBeDefined();
    const welcome = context() as { onboarding: Record<string, unknown> };
    const progress = { ...welcome, onboarding: { ...welcome.onboarding, step: 'projects' } };
    transact(() => untypedWrite(id).set('context', progress));
    const backup = await services.appData.exportBackup(dataDir, { name: 'unfinished-onboarding' });
    transact(() => untypedWrite(id).set('context', { onboarding: { step: 'changed after backup' } }));
    services.onboarding.complete();

    await services.appData.importBackup(backup);
    await expect.poll(() => opened.length).toBe(2);
    expect(threadId()).toBe(id);
    expect(context()).toEqual(progress);
    expect(services.onboarding.isComplete()).toBe(false);
    clientReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(opened).toHaveLength(2);
  } finally {
    unsubscribe();
  }
});
