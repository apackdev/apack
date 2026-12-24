// What the app takes and refuses as a setting of a shipped feature, by the fields its `settings.ts` has. Its defaults are
// held to them by every build.
import { expect, it } from 'vitest';
import { services } from '@apackdev/sdk/services';
import { ref, type FeatureName } from '#generated/ref.ts';

const set = (feature: FeatureName, path: string[], value: unknown) =>
  services.settings.set({ kind: 'feature', featureRef: ref(feature) }, path, value);

it.each<[FeatureName, string[], unknown]>([
  ['code', ['defaultBaseDirectory'], 1],
  ['terminal', ['max'], -1],
  ['terminal', ['max'], 1.5],
  ['terminal', ['bell'], true],
  ['terminal', ['scripts'], [{ id: 'x', label: 'X' }]],
  ['sourceControl', ['autoFetchIntervalSeconds'], 59],
  ['sourceControl', ['trailersRemovedOnCommit'], ['two words']],
  ['pages', ['tasksAt'], 'center'],
  ['threads', ['recentThreadsSortOrder'], 'unknown'],
  ['threads', ['recentThreadsLimit'], -1],
  ['threads', ['recordingLimitMinutes'], 0],
  ['threads', ['recordingLimitMinutes'], 61],
  ['threads', ['chat', 'quickPrompts'], [{ id: 'x', text: 'X', extra: true }]],
  ['pages', ['tags'], [{ name: 'Tag', color: false }]],
])('refuses %s %j = %j', (feature, path, value) => {
  expect(() => set(feature, path, value)).toThrow();
});

it.each<[FeatureName, string[], unknown]>([
  ['code', ['defaultBaseDirectory'], null],
  ['code', ['defaultBaseDirectory'], '/tmp'],
  ['pages', ['tags'], [{ name: 'Tag' }]],
])('takes %s %j = %j', (feature, path, value) => {
  set(feature, path, value);
  expect(services.settings.get({ kind: 'feature', featureRef: ref(feature) })).toMatchObject({ [path[0]!]: value });
});
