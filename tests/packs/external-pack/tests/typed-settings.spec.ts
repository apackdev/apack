// What a pack may change of its settings, and through which types: `#generated/settings` has a handle for each feature's
// settings and each group the pack declares, typed from their schemas.
import { describe, expect, it } from 'vitest';
import { featureSettings, packSettings } from '#generated/settings.ts';

describe("typed handles on the pack's own settings", () => {
  it('changes a setting of a feature and of a group, and puts each back to its default', () => {
    const memos = featureSettings.forFeature('memos');
    const assistant = packSettings.forGroup('assistant');

    memos.set({ path: ['listTitle'], value: 'Today' });
    assistant.set({ path: ['name'], value: 'Morgan' });
    expect([memos.get(), assistant.get()]).toEqual([{ listTitle: 'Today' }, { name: 'Morgan' }]);

    memos.reset();
    assistant.reset(['name']);
    expect([memos.get(), assistant.get()]).toEqual([{ listTitle: 'Memos' }, { name: 'Memo helper' }]);
  });

  it("takes only the settings the pack declares, as their schemas type them, and no other pack's", () => {
    // Never called: tsc checks these lines when it runs over the pack's tests
    const changes = () => {
      const title: string = featureSettings.forFeature('memos').get().listTitle;

      // @ts-expect-error the schema says a name is text
      packSettings.forGroup('assistant').set({ path: ['name'], value: 2 });
      // @ts-expect-error the group has no such setting
      packSettings.forGroup('assistant').reset(['nickname']);
      // @ts-expect-error no feature of this pack has that id
      featureSettings.forFeature('library');
      // @ts-expect-error another pack's settings are its own to read and change
      packSettings.forGroup('bundled-ui-fixture/assistant');

      return title;
    };
    expect(changes).toBeTypeOf('function');
  });
});
