// What a pack's tests reach through the test app beyond its systems.
import { afterEach, expect, it } from 'vitest';
import { createSettingsStore } from '@apackdev/host/settings';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { boundEars } from '@apackdev/sdk/ears';
import { startTestRuntime } from '@apackdev/sdk/testing';
import type { CommandScope } from '@apackdev/sdk/framework';
import { setAppPacks, startApp, stopRunningApps } from '../src/app.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({
  packs: registry,
  settings: createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged }),
});
registry.registerPack({
  id: 'memo-pack',
  features: {
    memos: {
      commands: { add: { run: ({ text }: { text: string }, { client }: CommandScope) => ({ text, client: client ?? 'a system' }) } },
    },
  },
});
setAppPacks(registry, 'memo-pack');

afterEach(() => stopRunningApps());

it('asks a feature’s command by the name its pack gives the feature, with none of its systems running', async () => {
  const app = await startApp({ systems: [] });
  await app.connect();
  expect(await app.ask('memos', { type: 'add', text: 'milk' })).toEqual({ ok: true, value: { text: 'milk', client: 'a system' } });
  expect(await app.ask('memo-pack/memos', { type: 'add', text: 'eggs' }, { client: 'window:1' })).toEqual({
    ok: true,
    value: { text: 'eggs', client: 'window:1' },
  });
});
