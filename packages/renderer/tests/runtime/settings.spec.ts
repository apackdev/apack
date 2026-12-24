// The settings of this window, over its connection: held as the backend has them, for the SDK's composables and the
// host's own forms, and changed by asking for it. What the held settings do with them is the host's
// (`packages/host/tests/fe/window-settings.spec.ts`).
import { afterEach, beforeEach, expect, it } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { useAppSettings } from '@apackdev/sdk/fe';
import { startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import type { SettingsSnapshot } from '@apackdev/sdk/types';
import { settingsPort, useHasSettings, useSettingsRecovery, useWindowSettingsSnapshot, windowSettings } from '@/runtime/settings';
import { arrived, mainProcess } from '../transport/main-process.ts';

const main = mainProcess();
Object.assign(window, { electronAPI: main.bridge });

const attention = { notifications: true, dockBadge: true };
const snapshot = (name: string): SettingsSnapshot => ({
  runId: 'run',
  revision: 0,
  status: 'ready',
  values: { app: { appearance: 'dark', attention, shortcuts: {}, personal: { name, address: {} }, projects: [] }, packs: {}, features: {} },
  catalog: { revision: 0, app: { title: 'App', schema: { type: 'object' }, defaults: {} }, packs: {}, features: {} },
});

let backend: ReturnType<typeof main.connect>;
let scope: EffectScope;
let stopHost: () => void;
const show = async (value: object) => {
  backend.show('host/settings snapshot', { ok: true, value, commit: 0 });
  await arrived();
};
beforeEach(() => {
  stopHost = startFeTestRuntime({ settings: settingsPort });
  scope = effectScope();
  backend = main.connect();
});
afterEach(async () => {
  scope.stop();
  windowSettings.disconnect();
  stopHost();
  backend.end();
  await arrived();
});

it('shows every form the settings as the backend has them, or what is wrong with them', async () => {
  const [app, all, recovery] = scope.run(() => [useAppSettings(), useWindowSettingsSnapshot(), useSettingsRecovery()] as const)!;
  expect([app.value, all.value, recovery.value]).toEqual([undefined, undefined, undefined]);
  const connected = windowSettings.connect();
  await arrived();
  await show({ snapshot: snapshot('Ada') });
  await connected;
  expect(app.value).toEqual(snapshot('Ada').values.app);
  expect(all.value).toEqual(snapshot('Ada'));

  await show({ snapshot: snapshot('Grace') });
  expect([app.value?.personal.name, all.value?.values.app.personal.name]).toEqual(['Grace', 'Grace']);

  const problems = [{ target: { kind: 'app' }, path: ['projects'], message: 'must be array' }];
  await show({ recovery: { version: { runId: 'run', revision: 0 }, problems } });
  expect([all.value, recovery.value?.problems]).toEqual([undefined, problems]);
});

it('says which features have settings of their own, as packs come and go', async () => {
  const hasSettings = scope.run(useHasSettings)!;
  expect(hasSettings('memos/notes'), 'before there are any').toBe(false);
  const connected = windowSettings.connect();
  await arrived();
  const { catalog, ...rest } = snapshot('Ada');
  const declared = { schema: { type: 'object' as const }, defaults: {} };
  await show({ snapshot: { ...rest, catalog: { ...catalog, features: { 'memos/notes': declared } } } });
  await connected;
  expect([hasSettings('memos/notes'), hasSettings('host/developer')]).toEqual([true, false]);
  await show({ snapshot: snapshot('Ada') });
  expect(hasSettings('memos/notes')).toBe(false);
});

it('are followed where something ends them, in a component or an effect scope', () => {
  expect(() => useWindowSettingsSnapshot()).toThrow('in a component or an effect scope');
});

it('asks for a change, and hands its form what is wrong with it', async () => {
  const connected = windowSettings.connect();
  await arrived();
  await show({ snapshot: snapshot('Ada') });
  await connected;
  const write = settingsPort.update({ kind: 'app' }, ['personal', 'name'], 'Grace');
  await arrived();
  expect(backend.asked).toMatchObject([
    {
      to: 'host/settings',
      name: 'update',
      args: {
        target: { kind: 'app' },
        path: ['personal', 'name'],
        value: 'Grace',
        condition: { expected: { exists: true, value: 'Ada' } },
      },
    },
  ]);
  backend.asked[0]!.answer({ ok: false, failure: { kind: 'refused', message: 'invalid', problems: ['must be shorter'] } });
  expect(await write).toEqual({ status: 'refused', problems: ['must be shorter'] });
});
