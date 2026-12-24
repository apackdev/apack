// The harness registers the pack in a registry of its own, one per test file, which the SDK's lookups read
import { describe, expect, it } from 'vitest';
import { registerPack, startApp, unregisterPack } from '@apackdev/tools/testing/harness';
import { defineFeature, definePack, entity, text } from '@apackdev/sdk/define';
import { getDesignated } from '@apackdev/sdk/designations';
import { untypedCreate, untypedQuery } from '@apackdev/sdk/ears';

describe("the test file's registry", () => {
  it('takes other packs, which the lookups then see', () => {
    const journal = defineFeature({ description: 'A journal', designation: 'journal', entities: { Entry: entity({ text: text() }) } });
    registerPack(definePack({ id: 'journal-pack', name: 'Journal', features: { journal } }));
    try {
      expect(getDesignated('journal')).toBe('journal-pack/journal');
      // What it stores is taken by the test's database too
      const id = untypedCreate('Entry', { text: 'Rain' }).id();
      expect(untypedQuery.ids(id).pickOne()).toMatchObject({ text: 'Rain' });
    } finally {
      unregisterPack('journal-pack');
    }
    expect(() => getDesignated('journal')).toThrow('No feature designated for "journal"');
  });
});

// A surface name nothing is registered under fails at once, naming the surfaces there are, rather than as a wait
// for its events timing out
describe('a test app given a surface name', () => {
  it('refuses one no surface is registered under', async () => {
    const app = await startApp({ systems: [] });
    expect(() => app.emitted('setings')).toThrow('No registered surface is named "setings" (it would be "default-setup/setings")');
    const started = Date.now();
    await expect(app.nextEmit('setings', 'SETTINGS_LOADED')).rejects.toThrow('No registered surface is named "setings"');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
