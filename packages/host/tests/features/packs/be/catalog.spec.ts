// What a window is built from, and what it is sent for its editors alone.
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { expect, it } from 'vitest';
import type { PackCatalogUpdate } from '../../../../src/features/packs/asks.ts';
import { createPacks } from '../../../../src/features/packs/be/index.ts';
import { PACK_LAYOUT } from '../../../../src/packs/layout.ts';
import { writeBuild } from '../../../../src/testing/builds.ts';
import { registry } from '../../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../../host-features.ts';
import { PACK_ID, useDataDir } from './running-packs.ts';

useDataDir();

const { manifest } = testPack({ id: PACK_ID, dsl: { memo: { entry: './memo.d.ts' } } });
const build = (memo: string) => writeBuild(path.join(resolveAppEnvironment().packsDir, PACK_ID), manifest, { dslDefinitions: { memo } });

it('is what each pack says of itself with which build of it there is, and leaves the types of its scripts to who follows those', async () => {
  using host = runHostFeatures(registry, { packs: createPacks(registry, { send: () => {} }) });
  const catalog = host.follow('packs', 'catalog');
  build('interface First {}');
  await host.ask('packs', 'refresh');

  const { packs } = catalog.last() as PackCatalogUpdate;
  expect(packs.find((pack) => pack.manifest.id === PACK_ID)).toEqual({
    manifest,
    enabled: true,
    build: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(JSON.stringify(packs)).not.toContain('interface');
  expect(JSON.stringify(packs), 'nor does it name a file of the build').not.toContain(PACK_LAYOUT.runtimeEntry);

  const definitions = host.follow('packs', 'dslDefinitions');
  await Promise.resolve();
  expect(definitions.last()).toEqual({ [PACK_ID]: { memo: 'interface First {}' } });
  build('interface Second {}');
  await host.ask('packs', 'refresh');
  expect(definitions.last()).toEqual({ [PACK_ID]: { memo: 'interface Second {}' } });
});
