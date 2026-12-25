// What a pack's tests reach through the test app beyond its systems.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createSettingsStore } from '@apackdev/host/settings';
import { state } from '@apackdev/state';
import { createPackRegistry } from '@apackdev/host/packs';
import { testPack } from '@apackdev/host/testing';
import type { AttentionItem } from '@apackdev/sdk/define';
import { boundEars } from '@apackdev/sdk/ears';
import { startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import type { CommandScope } from '@apackdev/sdk/framework';
import { setAppPacks, startApp, stopRunningApps } from '../../src/testing/app.ts';

const registry = createPackRegistry();
startTestRuntime({
  packs: registry,
  settings: createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged }),
});
/** The connections whose `watch` was stopped */
const stopped: unknown[] = [];
const cleared: unknown[] = [];
registry.registerPack(
  testPack({
    id: 'memo-pack',
    features: {
      memos: {
        commands: {
          add: ({ text }: { text: string }, { client }: CommandScope) => ({ text, client: client ?? 'a system' }),
          file: (args: object) => args,
          watch: async (_args: object, { client, signal }: CommandScope) =>
            new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => {
                stopped.push(client);
                resolve();
              }),
            ),
        },
      },
      reminders: {
        commands: { clear: () => void cleared.push('all') },
        system: state<{ data: { due: string[] } }, { type: 'DUE'; memo: string }>()({
          data: { due: [] },
          on: { DUE: ({ memo }, { data }) => ({ data: { due: [...data.due, memo] } }) },
        }),
        attention: ({ data }: { data: { due: string[] } }) =>
          data.due.map((memo) => ({ id: memo, reason: 'question', title: memo, since: 0, open: { type: 'OPEN', memo } })),
      },
    },
  }),
);
// A pack that has something left to do when it stops: what its system and it have done of that is in `done`
const done: string[] = [];
const inATurn = async (what: string) => {
  await new Promise((resolve) => setImmediate(resolve));
  done.push(what);
};
let onShutdown: () => void | Promise<void>;
beforeEach(() => {
  onShutdown = () => inATurn('its pack');
  done.length = 0;
});
registry.registerPack(
  testPack({
    id: 'diary-pack',
    onShutdown: () => onShutdown(),
    features: { pages: { system: state<{}, never>()({ setup: () => () => inATurn('its system') }) } },
  }),
);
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

it('has stopped once what its systems and packs had left to do is done', async () => {
  const app = await startApp({ systems: ['diary-pack/pages'] });
  await app.stop();
  expect(done).toEqual(['its system', 'its pack']);
});

it('is waited for by the harness when the test that stopped it did not wait', async () => {
  const app = await startApp({ systems: ['diary-pack/pages'] });
  void app.stop();
  expect(done).toEqual([]);
  await stopRunningApps();
  expect(done).toEqual(['its system', 'its pack']);
});

it.each([
  [
    'throws',
    () => {
      throw new Error('the disk is full');
    },
  ],
  ['returns a promise that rejects', () => Promise.reject(new Error('the disk is full'))],
])('fails to stop when a pack’s onShutdown %s, once its systems are done', async (_how, failing) => {
  const app = await startApp({ systems: ['diary-pack/pages'] });
  onShutdown = failing;
  await expect(app.stop()).rejects.toThrow('onShutdown failed when the test app stopped:\n  the disk is full');
  expect(done).toEqual(['its system']);
});

it('tells what needs the person from the system of the app that runs it', async () => {
  const app = await startApp({ systems: ['reminders'] });
  const attention = app.watchView<AttentionItem[]>('reminders', 'attention');
  expect(await attention.next()).toMatchObject({ ok: true, value: [] });
  await app.send('reminders', { type: 'DUE', memo: 'milk' });
  expect(await attention.next()).toMatchObject({ ok: true, value: [{ title: 'milk' }] });
});
