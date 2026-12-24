// Catalog definitions supply defaults; persisted choices remain separate from navigation visibility.
import { settingsOf } from '#generated/settings.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { bool, defineFeature, definePack, text, type AnyFeature } from '@apackdev/sdk/define';
import { getSettingsCatalog } from '@apackdev/sdk/framework';
import { getTestSettings, registerPack, resetTestData, unregisterPack } from '@apackdev/tools/testing/harness';

const registered: string[] = [];
/** Another pack with these features, registered as the app registers an installed one */
function register(id: string, features: Record<string, AnyFeature>): void {
  registerPack(definePack({ id, name: id, features }));
  registered.push(id);
}
const memos = defineFeature({ description: 'Memos', settings: { sort: text({ default: 'newest' }) } });
afterEach(() => {
  for (const id of registered.splice(0)) unregisterPack(id);
  resetTestData();
});

describe("packs' feature settings as defaults", () => {
  it("adds a registered pack's feature definitions and effective defaults, and drops them when it unregisters", () => {
    register('memo-pack', { memos });
    expect(getSettingsCatalog().features['memo-pack/memos']?.defaults).toEqual({ sort: 'newest' });
    expect(getTestSettings().get({ kind: 'feature', featureRef: 'memo-pack/memos' })).toEqual({ sort: 'newest' });
    expect(getTestSettings().getSnapshot().values.features['memo-pack/memos']).toEqual({ sort: 'newest' });

    unregisterPack('memo-pack');
    registered.length = 0;
    expect(getSettingsCatalog().features).not.toHaveProperty('memo-pack/memos');
  });

  it("stores only the user's changes, so a pack's defaults still leave with it after a settings update", () => {
    register('memo-pack', { memos });
    settingsOf('threads').set({ path: ['recentThreadsSortOrder'], value: 'created' });
    unregisterPack('memo-pack');
    registered.length = 0;
    expect(getTestSettings().getAll().features).not.toHaveProperty('memo-pack/memos');
  });

  it("keeps the user's stored settings over a pack's defaults", () => {
    register('memo-pack', { memos });
    getTestSettings().set({ kind: 'feature', featureRef: 'memo-pack/memos' }, ['sort'], 'oldest');
    expect(getTestSettings().get({ kind: 'feature', featureRef: 'memo-pack/memos' })).toEqual({ sort: 'oldest' });
  });

  // Settings are keyed by the surface's ref, so another pack's `code` feature has its own slice
  it("gives a pack naming a feature after this pack's its own settings identity", () => {
    const appCode = getSettingsCatalog().features['default-setup/code'];

    register('shadow-pack', { code: defineFeature({ description: 'Another code', settings: { shadowed: bool({ default: true }) } }) });

    expect(getSettingsCatalog().features['default-setup/code']).toEqual(appCode);
    // The other pack's `code` surface is its own, with its own settings
    expect(getSettingsCatalog().features['shadow-pack/code']?.defaults).toEqual({ shadowed: true });
  });

  it('holds no app shell state in the settings', () => {
    expect(getSettingsCatalog().features).not.toHaveProperty('_meta');
  });
});
