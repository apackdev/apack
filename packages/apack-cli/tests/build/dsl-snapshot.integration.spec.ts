// The definitions a pack's editors load are in its built snapshot, and an installed copy of the pack serves them
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { PACK_LAYOUT, readInstalledContributionCatalog, readPackBuild } from '@apackdev/host/packs';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { buildPack } from '../_support/pack-builds';

packagesBuiltOrRefuse('npm run packages:ensure');
let root: string;
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

it('publishes editor definitions without running the pack, readable from an installed copy without its source', async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-dsl-snapshot-'));
  const author = path.join(root, 'author');
  packFixture({
    at: author,
    manifest: {
      id: 'editor-data',
      name: 'Editor data',
      features: {},
      lifecycle: { onInit: 'src/lifecycle.ts#apply' },
      extensions: { dsl: { rows: { entry: 'src/rows.ts', targets: ['monaco'], prefix: 'row:' } } },
    },
    files: {
      'src/rows.ts': 'export interface Row { id: string }',
      'src/lifecycle.ts': 'throw new Error("Do not activate runtime"); export function apply() {}',
    },
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
  });
  await buildPack(author);
  const { snapshot } = readPackBuild(path.join(author, 'dist'));
  expect(snapshot.dslDefinitions?.rows).toContain('interface Row');
  expect(snapshot.dslDefinitions?.rows).toContain('id: string');
  expect(fs.readFileSync(path.join(author, 'dist', PACK_LAYOUT.feEntry), 'utf8')).not.toContain('interface Row');
  const installedRoot = path.join(root, 'packs');
  fs.cpSync(path.join(author, 'dist'), path.join(installedRoot, 'editor-data'), { recursive: true });
  const catalog = readInstalledContributionCatalog(installedRoot, new Set(['editor-data']));
  expect(catalog.dsl()).toMatchObject([
    {
      type: 'rows',
      packId: 'editor-data',
      enabled: false,
      definitions: snapshot.dslDefinitions!.rows,
      declaration: { prefix: 'row:' },
    },
  ]);
  expect(fs.existsSync(path.join(installedRoot, 'editor-data/src'))).toBe(false);
});
