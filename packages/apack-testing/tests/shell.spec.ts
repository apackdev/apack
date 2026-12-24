// The window of the harness hears what the backend says in the order in which the app's windows do.
import { afterEach, expect, it, vi } from 'vitest';
import {
  APPLICATION_SYSTEM_EVENTS,
  createApplicationSystem,
  createDeveloper,
  createPacks,
  hostDeclaration,
  hostRegistration,
} from '@apackdev/host/features';
import { HOST_ENTITY_TYPES } from '@apackdev/host/app-state';
import { createSettingsStore } from '@apackdev/host/settings';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { state } from '@apackdev/state';
import type { PaletteEntry } from '@apackdev/sdk/define';
import { boundEars, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { untypedAsk, untypedBroadcast } from '@apackdev/sdk/events';
import { untypedUseView } from '@apackdev/sdk/fe';
import { defineViews } from '@apackdev/sdk/framework';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { effectScope, watch, type EffectScope } from 'vue';
import { setAppPacks, startApp, stopRunningApps } from '../src/app.ts';
import { startShell, stopRunningShells } from '../src/shell.ts';

const MEMOS = 'memo-pack/memos';
const NEW_MEMO: PaletteEntry = { id: 'new', title: 'New memo', shortcut: 'f6', event: { type: 'NEW' } };
const texts = () =>
  untypedQuery('Memo')
    .pick(['text'])
    .map(({ text }) => String(text));

const registry = createNativePackTestRegistry({ nativeDeclarations: [hostDeclaration] });
startTestRuntime({
  packs: registry,
  entityTypes: ['Memo', ...HOST_ENTITY_TYPES],
  settings: createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged }),
});
// The app's own features, whose settings a window follows from its start
registry.registerPack(
  hostRegistration({
    application: { machine: createApplicationSystem(registry), receives: APPLICATION_SYSTEM_EVENTS },
    developer: createDeveloper(registry),
    packs: createPacks(registry, { send: () => {} }),
  }),
);
registry.registerPack({
  id: 'memo-pack',
  features: {
    memos: {
      commands: {
        add: { run: ({ text }: { text: string }) => void untypedCreate('Memo', { text }) },
        announce: {
          run: ({ text }: { text: string }) => {
            untypedCreate('Memo', { text });
            untypedBroadcast(MEMOS, { type: 'ADDED', text });
          },
        },
      },
      surface: { receives: ['ADDED'] },
      views: defineViews({ texts }),
    },
  },
});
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
  await startShell('memo-pack', { surfaces: { memos: { state: surface as never } } }, registry, {});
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
  await startShell('memo-pack', { surfaces: { memos: { state: surface as never } }, ...options }, registry, {});
  expect(started).toEqual([ownsAppLayout]);
});

it.each([
  ['runs a command by its keys', 'gives what the feature declares', { palette: [NEW_MEMO] }, true, ['NEW']],
  ['listens for no key', 'gives nothing of it', {}, false, []],
])('%s where a test %s', async (_does, _gives, declared, isTaken, expected) => {
  const page = new EventTarget();
  vi.stubGlobal('window', page);
  const heard: string[] = [];
  const surface = state<{}, { type: 'NEW' }>()({ on: { NEW: ({ type }) => void heard.push(type) } });
  await startShell('memo-pack', { surfaces: { memos: { state: surface as never, ...declared } } }, registry, {});

  const press = new Event('keydown', { cancelable: true });
  page.dispatchEvent(Object.assign(press, { key: 'F6', code: 'F6', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }));
  expect(press.defaultPrevented).toBe(isTaken);
  expect(heard).toEqual(expected);
});
