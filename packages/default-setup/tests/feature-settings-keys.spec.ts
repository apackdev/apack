// A pack names its own features' settings by id; a raw settings target names their owner in full.
import { describe, expect, it } from 'vitest';
import type { IdOf } from '@apackdev/sdk/define';
import { untypedQuery } from '@apackdev/sdk/ears';
import { settingsOf } from '#generated/settings.ts';
import { services } from '@apackdev/sdk/services';
import { ref } from '#generated/ref.ts';

const stored = () => untypedQuery.ids('Settings-app' as IdOf).pickOne(['data'])?.data;

describe('feature settings identities', () => {
  it('keeps what a feature sets under its name in the app', () => {
    settingsOf('threads').set({ path: ['recentThreadsSortOrder'], value: 'created' });

    expect(stored()).toEqual({ features: { 'default-setup/threads': { recentThreadsSortOrder: 'created' } } });
    expect(services.settings.get({ kind: 'feature', featureRef: 'default-setup/threads' })).toMatchObject({
      recentThreadsSortOrder: 'created',
    });
  });

  it('refuses malformed or unavailable raw targets without writing', () => {
    expect(() => services.settings.get({ kind: 'feature', featureRef: 'threads' as `${string}/${string}` })).toThrow('settings target');
    expect(() => services.settings.get({ kind: 'feature', featureRef: 'default-setup/thread' })).toThrow(
      'settings definition is unavailable',
    );
    expect(() => services.settings.set({ kind: 'feature', featureRef: 'threads' as `${string}/${string}` }, ['sort'], 'oldest')).toThrow(
      'settings target',
    );
    expect(stored()).toBeUndefined();
  });
});

it('rejects misspelled generated feature handles at compile time', () => {
  const typed = (): void => {
    // @ts-expect-error no settings definition has this name
    settingsOf('pagse');
    // @ts-expect-error a raw target requires a qualified feature identity
    services.settings.get({ kind: 'feature', featureRef: 'threads' });
  };
  expect(ref('pages')).toBe('default-setup/pages');
  expect(typeof typed).toBe('function');
});
