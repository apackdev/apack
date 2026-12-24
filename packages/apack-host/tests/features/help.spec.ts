import { afterAll, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import type { HelpCatalog } from '@apackdev/sdk/framework';
import { registry } from '../packs/runtime/test-host.ts';
import { runHostFeatures } from './host-features.ts';

const host = runHostFeatures(registry);
afterAll(() => host[Symbol.dispose]());

const helped = { ...testPack({ id: 'helped', name: 'Helped' }), help: [{ id: 'intro', title: 'Intro', body: 'Body' }] };

it("shows the packs' help, and shows it again as packs come and go", async () => {
  const followed = host.follow('help', 'catalog');
  await Promise.resolve();
  expect(followed.last()).toEqual({ articles: [] });

  registry.registerPack(helped);
  expect(followed.last()).toEqual({
    articles: [{ packId: 'helped', packName: 'Helped', id: 'intro', title: 'Intro', body: 'Body' }],
  } satisfies HelpCatalog);

  registry.unregisterPack('helped');
  expect(followed.last()).toEqual({ articles: [] });

  const shown = followed.updates.length;
  followed.stop();
  registry.registerPack(helped);
  expect(followed.updates).toHaveLength(shown);
  registry.unregisterPack('helped');
});
