// The packs that come with the app: which are offered, and which are refused with why. None of their code runs for it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { PACK_FILE } from '../../src/pack-format/index.ts';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readAppPackSources } from '../../src/packs/app-sources.ts';
import { installPackFromLocal, restoreShippedPack } from '../../src/packs/installer.ts';
import { PACK_LAYOUT, readPackBuild } from '../../src/packs/layout.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import { writeBuild } from '../../src/testing/builds.ts';

startTestRuntime({ appVersion: '1.0.0' });

let tmp: string;
let root: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-app-sources-'));
  root = path.join(tmp, 'sources');
  fs.mkdirSync(root);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function source(folder: string, name = 'Memos'): string {
  const dir = path.join(root, folder);
  writeBuild(path.join(dir, 'dist'), testPack({ id: 'memo-pack', name }).manifest);
  fs.writeFileSync(path.join(dir, PACK_FILE), 'throw new Error("The source of a pack was run");');
  return dir;
}

it('has a pack by the id of its build, whatever its folder is called, with the files an install would have', () => {
  const dir = source('some-folder');
  const { sources, problems } = readAppPackSources(root);
  expect(problems).toEqual([]);
  expect(sources).toMatchObject([
    { id: 'memo-pack', dir, manifest: { name: 'Memos' }, sourceRevision: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ]);
  expect(sources[0].files).toEqual(readPackBuild(path.join(dir, 'dist')).integrity.files);
});

it('passes over a folder that is no pack', () => {
  fs.mkdirSync(path.join(root, 'notes'));
  expect(readAppPackSources(root)).toEqual({ sources: [], problems: [] });
  expect(readAppPackSources(path.join(root, 'absent'))).toEqual({ sources: [], problems: [] });
});

it.each<[what: string, breakIt: (dir: string) => void, id: string]>([
  ['isn’t built', (dir) => fs.rmSync(path.join(dir, 'dist'), { recursive: true }), 'folder'],
  ['was changed after its build', (dir) => fs.appendFileSync(path.join(dir, 'dist', PACK_LAYOUT.runtimeEntry), '\n// edited'), 'memo-pack'],
])('says why a pack is not offered: one that %s', (_what, breakIt, id) => {
  const dir = source('folder');
  breakIt(dir);
  expect(readAppPackSources(root)).toEqual({ sources: [], problems: [{ id, dir, message: expect.any(String) }] });
});

it('offers neither of two folders with one pack, naming both', () => {
  const dirs = [source('first'), source('second')];
  const { sources, problems } = readAppPackSources(root);
  expect(sources).toEqual([]);
  expect(problems).toEqual(
    dirs.map((dir) => ({ id: 'memo-pack', dir, message: `Duplicate app-shipped pack "memo-pack" in ${dirs.join(' and ')}` })),
  );
});

it('is in the catalog beside what is installed, and gone from it with the folder', () => {
  source('memos');
  let folder: string | undefined = root;
  const registry = createPackRegistry({ appPackSourcesDir: () => folder });
  const refresh = () => registry.refreshCatalog(path.join(tmp, 'packs'), new Map());
  refresh();
  expect(registry.catalog.getSnapshot()).toMatchObject({ packs: [], appPackSources: { sources: [{ id: 'memo-pack' }] } });
  folder = undefined;
  refresh();
  expect(registry.catalog.getSnapshot().appPackSources).toEqual({ sources: [], problems: [] });
});

it('isn’t restored from when it is another than the one that was offered, and what is installed stays', async () => {
  const dir = source('memos');
  const packs = path.join(tmp, 'packs');
  const installedPacksFile = path.join(tmp, 'installed-packs.json');
  await installPackFromLocal(dir, packs, { installedPacksFile });
  const [offered] = readAppPackSources(root).sources;
  const [records, { revision }] = [fs.readFileSync(installedPacksFile, 'utf8'), readPackBuild(path.join(packs, 'memo-pack'))];
  source('memos', 'Memos again');
  await expect(
    restoreShippedPack('memo-pack', dir, packs, { installedPacksFile, expectedSourceRevision: offered.sourceRevision }),
  ).rejects.toThrow('that comes with apack has changed');
  expect(fs.readFileSync(installedPacksFile, 'utf8')).toBe(records);
  expect(readPackBuild(path.join(packs, 'memo-pack')).revision).toBe(revision);
});
