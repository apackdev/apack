// The window of the harness hears what the backend says in the order in which the app's windows do.
import { afterEach, expect, it, vi } from 'vitest';
import { createApplicationSystem, createDeveloper, createPacks, hostPack } from '@apackdev/host/features';
import { HOST_ENTITIES } from '@apackdev/host/app-state';
import { createPackRegistry } from '@apackdev/host/packs';
import { createSettingsStore } from '@apackdev/host/settings';
import { testPack } from '@apackdev/host/testing';
import { state } from '@apackdev/state';
import { boundEars, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { untypedAsk, untypedBroadcast } from '@apackdev/sdk/events';
import { untypedUseView } from '@apackdev/sdk/fe';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { effectScope, watch, type EffectScope } from 'vue';
import { setAppPacks, startApp, stopRunningApps } from '../../src/testing/app.ts';
import { startShell, stopRunningShells } from '../../src/testing/shell.ts';

const MEMOS = 'memo-pack/memos';
const texts = () =>
  untypedQuery
    .of('Memo')
    .all(['text'])
    .map(({ text }) => String(text));

const registry = createPackRegistry();
startTestRuntime({
  packs: registry,
  rowRules: { ...HOST_ENTITIES, Memo: { fields: { text: { type: 'string' } } } },
  settings: createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged }),
});
// The app's own features, whose settings a window follows from its start
registry.registerPack(
  hostPack({
    application: createApplicationSystem(registry),
    developer: createDeveloper(registry),
    packs: createPacks(registry, { send: () => {} }),
  }),
);
const pack = testPack({
  id: 'memo-pack',
  features: {
    memos: {
      commands: {
        add: ({ text }: { text: string }) => void untypedCreate('Memo', { text }),
        announce: ({ text }: { text: string }) => {
          untypedCreate('Memo', { text });
          untypedBroadcast(MEMOS, { type: 'ADDED', text });
        },
      },
      views: { texts },
      surface: {
        label: 'Memos',
        icon: 'NotebookPen',
        state: './state.ts',
        canvas: './canvas.vue',
        palette: [{ id: 'new', title: 'New memo', shortcut: 'f6', event: { type: 'NEW' } }],
      },
    },
  },
});
registry.registerPack(pack);
setAppPacks(registry, 'memo-pack');

let window: EffectScope | undefined;
afterEach(async () => {
  window?.stop();
  vi.unstubAllGlobals();
  stopRunningShells();
  await stopRunningApps();
  resetTestData();
});

/** What the window saw and heard, in order: the memos that its view showed, what it was told and what it was answered */
async function openWindow() {
  const app = await startApp({ systems: [] });
  await app.connect();
  const heard: string[] = [];
  const surface = state<{}, { type: 'ADDED'; text: string }>()({
    on: { ADDED: ({ text }) => void heard.push(`told of ${text}`) },
  });
  await startShell(pack.manifest, { surfaces: { memos: { state: surface as never } } }, registry);
  window = effectScope();
  window.run(() => {
    const view = untypedUseView<string[]>(MEMOS, 'texts');
    watch(
      () => view.data,
      (memos) => heard.push(`shown ${memos?.join(' ')}`),
      { flush: 'sync' },
    );
  });
  await expect.poll(() => heard).toEqual(['shown ']);
  heard.length = 0;
  return {
    heard,
    ask: async (name: string, text: string) => {
      const outcome = await untypedAsk(MEMOS, name, { text });
      heard.push(outcome.ok ? `answered for ${text}` : outcome.failure.message);
    },
  };
}

it('answers a window once the views it follows show what was stored', async () => {
  const { heard, ask } = await openWindow();
  await ask('add', 'milk');
  await ask('add', 'eggs');
  expect(heard).toEqual(['shown milk', 'answered for milk', 'shown milk eggs', 'answered for eggs']);
});

it('tells a surface once the views its window follows show what was stored', async () => {
  const { heard, ask } = await openWindow();
  await ask('announce', 'milk');
  expect(heard).toEqual(['shown milk', 'told of milk', 'answered for milk']);
});

it.each([
  ['the app’s main window', { isMain: true }, true],
  ['one that a surface was popped out into', {}, false],
])('tells a surface once, as it starts, that it is in %s', async (_window, options, ownsAppLayout) => {
  const started: unknown[] = [];
  const surface = state<{}, { type: 'SURFACE_STARTED'; ownsAppLayout: boolean }>()({
    on: { SURFACE_STARTED: (event) => void started.push(event.ownsAppLayout) },
  });
  const app = await startApp({ systems: [] });
  await app.connect();
  await startShell(pack.manifest, { surfaces: { memos: { state: surface as never } }, ...options }, registry);
  expect(started).toEqual([ownsAppLayout]);
});

it.each([
  ['runs a command of the pack’s by its keys', 'F6', true, ['NEW']],
  ['leaves keys that are no command’s to the page', 'F7', false, []],
])('%s', async (_does, key, isTaken, expected) => {
  const page = new EventTarget();
  vi.stubGlobal('window', page);
  const heard: string[] = [];
  const surface = state<{}, { type: 'NEW' }>()({ on: { NEW: ({ type }) => void heard.push(type) } });
  await startShell(pack.manifest, { surfaces: { memos: { state: surface as never } } }, registry);

  const press = new Event('keydown', { cancelable: true });
  page.dispatchEvent(Object.assign(press, { key, code: key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }));
  expect(press.defaultPrevented).toBe(isTaken);
  expect(heard).toEqual(expected);
});
