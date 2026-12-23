// What a pack's tests reach through the test app beyond its systems.
import { afterEach, expect, it } from 'vitest';
import { createSettingsStore } from '@apackdev/host/settings';
import { state } from '@apackdev/state';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { boundEars } from '@apackdev/sdk/ears';
import { startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import type { CommandScope } from '@apackdev/sdk/framework';
import { setAppPacks, startApp, stopRunningApps } from '../src/app.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({
  packs: registry,
  settings: createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged }),
});
/** The connections whose `watch` was stopped */
const stopped: unknown[] = [];
const cleared: unknown[] = [];
registry.registerPack({
  id: 'memo-pack',
  features: {
    memos: {
      commands: {
        add: { run: ({ text }: { text: string }, { client }: CommandScope) => ({ text, client: client ?? 'a system' }) },
        file: { run: (args: object) => args },
        watch: {
          run: (_args: object, { client, signal }: CommandScope) =>
            new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => {
                stopped.push(client);
                resolve();
              }),
            ),
        },
      },
    },
    reminders: {
      commands: { clear: { run: () => cleared.push('all') } },
      system: {
        machine: state<{ data: { due: string[] } }, { type: 'DUE'; memo: string }>()({
          data: { due: [] },
          on: { DUE: ({ memo }, { data }) => ({ data: { due: [...data.due, memo] } }) },
        }) as never,
        receives: ['DUE'],
      },
      views: { attention: ({ data }: { data: { due: string[] } }) => data.due },
    },
  },
});
setAppPacks(registry, 'memo-pack');

afterEach(() => stopRunningApps());

it('asks a feature’s command by the name its pack gives the feature, with none of its systems running', async () => {
  const app = await startApp({ systems: [] });
  await app.connect();
  expect(await app.ask('memos', 'add', { text: 'milk' })).toEqual({ ok: true, value: { text: 'milk', client: 'a system' } });
  expect(await app.ask('memo-pack/memos', 'add', { text: 'eggs' }, { client: 'window:1' })).toEqual({
    ok: true,
    value: { text: 'eggs', client: 'window:1' },
  });
});

it('hands over every argument, one called `type` too', async () => {
  const app = await startApp({ systems: [] });
  expect(await app.ask('memos', 'file', { type: 'note', id: 7 })).toEqual({ ok: true, value: { type: 'note', id: 7 } });
});

it('ends what was asked on a connection when that ends, and nothing that another asked', async () => {
  const app = await startApp({ systems: [] });
  const [first, second] = ['window:1', 'window:2'].map((client) => app.ask('memos', 'watch', {}, { client }));
  await app.settle();
  await app.endConnection('window:1');
  expect(await first).toMatchObject({ ok: false, failure: { kind: 'disconnected' } });
  expect(stopped).toEqual(['window:1']);
  await app.endConnection('window:2');
  expect(await second).toMatchObject({ ok: false, failure: { kind: 'disconnected' } });
});

it('runs nothing that a system is told to do and has to be asked, and says so', async () => {
  const app = await startApp({ systems: ['reminders'] });
  await app.send('reminders', { type: 'clear' });
  expect(cleared).toEqual([]);
  expect(takeSystemErrors()).toMatchObject([{ message: expect.stringContaining('when it is asked') }]);
  expect(await app.ask('reminders', 'clear')).toMatchObject({ ok: true });
  expect(cleared).toEqual(['all']);
});

it('tells what needs the person from the system of the app that runs it', async () => {
  const app = await startApp({ systems: ['reminders'] });
  const attention = app.watchView<string[]>('reminders', 'attention');
  expect(await attention.next()).toMatchObject({ ok: true, value: [] });
  await app.send('reminders', { type: 'DUE', memo: 'milk' });
  expect(await attention.next()).toMatchObject({ ok: true, value: ['milk'] });
});
