import { afterAll, expect, it } from 'vitest';
import type { HelpCatalog } from '@apackdev/sdk/framework';
import { testPacks } from '@apackdev/sdk/testing';
import { registry } from '../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../host-features.ts';

const host = runHostFeatures(registry);
afterAll(() => host[Symbol.dispose]());

it("shows the packs' help, and shows it again as packs come and go", async () => {
  const followed = host.follow('help', 'catalog');
  await Promise.resolve();
  const titles = () => (followed.last() as HelpCatalog).articles.map((article) => article.title);
  expect(titles()).toEqual([]);

  testPacks.help.set('helped', [{ packId: 'helped', packName: 'Helped', id: 'intro', title: 'Intro', body: 'Body' }]);
  registry.registerPack({ id: 'helped', features: {} });
  expect(titles()).toEqual(['Intro']);

  testPacks.help.delete('helped');
  registry.unregisterPack('helped');
  expect(titles()).toEqual([]);

  const shown = followed.updates.length;
  followed.stop();
  testPacks.help.set('helped', [{ packId: 'helped', packName: 'Helped', id: 'intro', title: 'Intro', body: 'Body' }]);
  registry.registerPack({ id: 'helped', features: {} });
  expect(followed.updates).toHaveLength(shown);
  testPacks.help.delete('helped');
  registry.unregisterPack('helped');
});
