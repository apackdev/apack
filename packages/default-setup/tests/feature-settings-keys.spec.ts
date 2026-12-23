// Generated handles resolve local names; raw settings targets require qualified owner identities.
import { describe, expect, it } from 'vitest';
import type { IdOf } from '@apackdev/sdk/define';
import { untypedQuery } from '@apackdev/sdk/ears';
import { settingsOf } from '#generated/settings.ts';
import { services } from '@apackdev/sdk/services';
import { ref } from '#generated/ref.ts';

const stored = () => untypedQuery.ids('Settings-app' as IdOf).pickOne(['data'])?.data;

describe('feature settings identities', () => {
  it('resolves local and qualified handles to the same owner', () => {
    settingsOf('threads').set({ path: ['recentThreadsSortOrder'], value: 'created' });

    expect(stored()).toEqual({ features: { 'default-setup/threads': { recentThreadsSortOrder: 'created' } } });
    expect(settingsOf('default-setup/threads').get().recentThreadsSortOrder).toBe('created');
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
    settingsOf('nots');
    // @ts-expect-error a raw target requires a qualified feature identity
    services.settings.get({ kind: 'feature', featureRef: 'threads' });
  };
  expect(ref('notes')).toBe('default-setup/notes');
  expect(typeof typed).toBe('function');
});
