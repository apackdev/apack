// What a window is built from, and what it is sent for its editors alone.
import * as path from 'node:path';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { afterEach, expect, it } from 'vitest';
import type { DeclaredPacksView } from '../../../../src/features/packs/asks.ts';
import { createPacks } from '../../../../src/features/packs/be/index.ts';
import { PACK_LAYOUT } from '../../../../src/packs/layout.ts';
import { writeInstalledPackFixture } from '../../../packs/runtime/build-fixture.ts';
import { registry } from '../../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../../host-features.ts';
import { PACK_ID, useDataDir } from './running-packs.ts';

useDataDir();

const { native } = registry.catalog.getSnapshot();
afterEach(() => registry.catalog.setNative(native));

it('says which scripts a pack declares, and leaves their definitions to who follows those', async () => {
  const dsl = { memo: { entry: 'types.ts', targets: ['monaco' as const] } };
  const build = (text: string) =>
    writeInstalledPackFixture(
      path.join(resolveAppEnvironment().packsDir, PACK_ID),
      { id: PACK_ID, name: 'Memos', version: '1.0.0', extensions: { dsl } },
      { memo: text },
    );
  using host = runHostFeatures(registry, { packs: createPacks(registry, { send: () => {} }) });
  registry.catalog.setNative([...registry.catalog.getSnapshot().native, { id: 'own', dsl, dslDefinitions: { memo: 'interface Own {}' } }]);
  const catalog = host.follow('packs', 'catalog');
  build('interface First {}');
  await host.ask('packs', 'refresh');

  const declared = catalog.last() as DeclaredPacksView;
  expect(declared.packs.map(({ snapshot }) => snapshot.manifest.extensions?.dsl)).toEqual([dsl]);
  expect(declared.native.at(-1)).toEqual({ id: 'own', dsl });
  expect(JSON.stringify(declared)).not.toContain('interface');

  const definitions = host.follow('packs', 'dslDefinitions');
  await Promise.resolve();
  expect(definitions.last()).toEqual({ own: { memo: 'interface Own {}' }, [PACK_ID]: { memo: 'interface First {}' } });
  build('interface Second {}');
  await host.ask('packs', 'refresh');
  expect(definitions.last()).toMatchObject({ [PACK_ID]: { memo: 'interface Second {}' } });
});

it("names a pack's build, and none of the files in it", async () => {
  using host = runHostFeatures(registry, { packs: createPacks(registry, { send: () => {} }) });
  const catalog = host.follow('packs', 'catalog');
  writeInstalledPackFixture(path.join(resolveAppEnvironment().packsDir, PACK_ID), { id: PACK_ID, name: 'Memos', version: '1.0.0' });
  await host.ask('packs', 'refresh');

  const { packs } = catalog.last() as DeclaredPacksView;
  expect(packs).toMatchObject([{ buildRevision: expect.stringMatching(/^[a-f0-9]{64}$/) }]);
  expect(JSON.stringify(packs)).not.toContain(PACK_LAYOUT.runtimeEntry);
});
