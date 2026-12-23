// What the app takes and refuses as a setting of a shipped feature, by the fields its `settings.ts` has. Its defaults are
// held to them by every build.
import { expect, it } from 'vitest';
import { services } from '@apackdev/sdk/services';
import { ref, type FeatureName } from '#generated/ref.ts';

const set = (feature: FeatureName, path: string[], value: unknown) =>
  services.settings.set({ kind: 'feature', featureRef: ref(feature) }, path, value);

it.each<[FeatureName, string[], unknown]>([
  ['code', ['maxTerminals'], -1],
  ['code', ['maxTerminals'], 1.5],
  ['code', ['autoFetchIntervalSeconds'], 59],
  ['code', ['baseDirectory'], 1],
  ['code', ['cliPaths'], { shell: 1 }],
  ['code', ['terminalScripts'], [{ id: 'x', label: 'X' }]],
  ['database', ['hotkeys'], { executeQuery: { key: 'Enter', modifiers: [1] } }],
  ['logs', ['maxLogs'], 99],
  ['logs', ['maxLogs'], 10001],
  ['notes', ['tasklistPanelPosition'], 'center'],
  ['threads', ['recentThreadsSortOrder'], 'unknown'],
  ['threads', ['recentThreadsLimit'], -1],
  ['threads', ['recordingLimitMinutes'], 0],
  ['threads', ['recordingLimitMinutes'], 61],
  ['threads', ['chat', 'modes'], [{ id: 'x', name: 'X', description: 'Mode', extra: true }]],
  ['library', ['tags'], [{ name: 'Tag', color: false }]],
])('refuses %s %j = %j', (feature, path, value) => {
  expect(() => set(feature, path, value)).toThrow();
});

it.each<[FeatureName, string[], unknown]>([
  ['code', ['baseDirectory'], null],
  ['code', ['baseDirectory'], '/tmp'],
  ['library', ['tags'], [{ name: 'Tag' }]],
])('takes %s %j = %j', (feature, path, value) => {
  set(feature, path, value);
  expect(services.settings.get({ kind: 'feature', featureRef: ref(feature) })).toMatchObject({ [path[0]!]: value });
});
