// A pack that is loaded again after a build: the new one is in place before the one before it ends, and when it can't be,
// that one runs on as it was.
import { registry } from './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { _appDirOf, resolveAppEnvironment } from '@apackdev/sdk/utils';
import { resetTestData } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appliedContent, appState } from '../../../src/app-state/index.ts';
import { packRecord } from '../../../src/packs/installed.ts';
import { getLoadedPackEntries, PACK_LAYOUT } from '../../../src/packs/layout.ts';
import { loadAppPacks } from '../../../src/packs/runtime/loader.ts';
import { reloadPackById } from '../../../src/packs/runtime/reload.ts';
import { reseal, writeRunnableBuild } from '../../../src/testing/builds.ts';

const ID = 'memos-pack';
const CONTENT = `${PACK_LAYOUT.contentDir}/memos.content.json`;
const memo = (title: string) => JSON.stringify({ records: [{ entity: 'Memo', title }] });

let tmp: string;
/** What the pack did, in order */
let did: string[];
const bus = { send: vi.fn() };
const told = () => bus.send.mock.calls.map(([{ type }]) => type as string);

interface Build {
  version?: string;
  /** Members of its definition besides */
  also?: string;
  services?: string;
  files?: Record<string, string>;
  prologue?: string;
}

/** Puts a build of the pack where it is installed, over the one there is */
const build = ({ version = '1.0.0', also = '', services = '{}', files, prologue }: Build = {}) =>
  writeRunnableBuild(path.join(_appDirOf(tmp), 'packs'), {
    version,
    prologue,
    files,
    definition: `{
      id: '${ID}', name: 'Memos', onShutdown() { globalThis.memosDid.push('${version} ends'); },
      features: {
        memos: defineFeature({
          description: 'Memos', entities: { Memo: entity({ title: text() }) }, services: ${services},
          system: state()({ data: {}, on: { PING: () => undefined } }),
        }),
      },
      content: { memos: { path: './src/content/memos', format: { format: 'json', entity: 'Memo', identity: ['title'] } } },
      ${also}
    }`,
  });
const reload = () => reloadPackById(registry, ID, bus as never);

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-reload-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', tmp);
  vi.stubGlobal('memosDid', (did = []));
  resetTestData();
  build();
  loadAppPacks(registry);
  bus.send.mockReset();
});
afterEach(() => {
  for (const id of [ID, 'other-pack']) if (registry.getPackRegistration(id)) registry.unregisterPack(id);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('a new build', () => {
  it('takes the place of the one before, which ends, and its systems and then all others are told', async () => {
    const [before] = registry.loadedPacks();
    build({ version: '2.0.0' });
    let versionWhenTold: string | undefined;
    bus.send.mockImplementation(({ type }) => {
      if (type === 'PACK_CHANGED') versionWhenTold = registry.loadedPacks()[0].manifest.version;
    });
    await reload();
    const [after] = registry.loadedPacks();
    expect(after.manifest.version).toBe('2.0.0');
    expect(after.build.revision).not.toBe(before.build.revision);
    expect(registry.catalog.get(ID)?.build).toBe(after.build.revision);
    expect(did).toEqual(['1.0.0 ends']);
    expect(bus.send.mock.calls.map(([event]) => event)).toEqual([
      { type: 'TEARDOWN_PACK', packId: ID, systemIds: [`${ID}/memos`] },
      { type: 'RELOAD_PACK', packId: ID, systemIds: [`${ID}/memos`] },
      { type: 'PACK_CHANGED', packId: ID },
    ]);
    expect(versionWhenTold).toBe('2.0.0');
  });

  it('is another registration for a window though its files are the same, and leaves no record of a pack that is as it should be', async () => {
    const [before] = getLoadedPackEntries(registry);
    await reload();
    const [after] = getLoadedPackEntries(registry);
    expect(after.buildRevision).toBe(before.buildRevision);
    expect(after.registrationId).not.toBe(before.registrationId);
    expect(fs.existsSync(resolveAppEnvironment().installedPacksFile)).toBe(false);
  });

  it('has the migrations run that its data hasn’t been through', async () => {
    appState.update({ packVersions: { [ID]: '1.0.0' } });
    const migrations = ['1.0.0', '1.1.0'].map(
      (target) => `'${target}': { description: 'memos', up: () => void globalThis.memosDid.push('to ${target}') }`,
    );
    build({ version: '1.1.0', also: `migrations: { pack: { ${migrations.join(', ')} } },` });
    await reload();
    expect(did).toEqual(['1.0.0 ends', 'to 1.1.0']);
    expect(appState.get().packVersions).toEqual({ [ID]: '1.1.0' });
  });

  it('has its content applied when that is other content', async () => {
    await reload();
    const first = appliedContent.get(ID).revision;
    await reload();
    expect(appliedContent.get(ID).revision).toBe(first);
    build({ files: { [`${PACK_LAYOUT.contentDir}/media/memos/a.txt`]: 'other' } });
    await reload();
    expect(appliedContent.get(ID).revision).not.toBe(first);
  });
});

describe('a new build of which the data can’t be brought up to date', () => {
  const restarted = () => expect(told()).toEqual(['TEARDOWN_PACK', 'RELOAD_PACK', 'PACK_CHANGED']);

  it('runs all the same, for its content', async () => {
    build({ files: { [CONTENT]: memo('No such row') } });
    await expect(reload()).rejects.toThrow(`${ID} was reloaded, but its content couldn't be applied`);
    expect(packRecord(ID).lastError).toContain('Memo');
    expect(appliedContent.get(ID).failed).toBe(true);
    restarted();
  });

  it('runs all the same, for what it does as it starts', async () => {
    build({ also: `onInit() { throw new Error('its drawer is stuck'); },` });
    await expect(reload()).rejects.toThrow(`${ID} was reloaded, but its data couldn't be updated: its drawer is stuck`);
    restarted();
  });
});

describe('a new build that can’t run', () => {
  it.each<[what: string, put: () => void, problem: string]>([
    ['its code throws', () => void build({ prologue: `throw new Error('no such luck');` }), 'no such luck'],
    [
      'a name of it is another pack’s',
      () => {
        registry.registerPack(testPack({ id: 'other-pack', features: { notes: { services: { taken: {} } } } }));
        build({ services: '{ taken: {} }' });
      },
      'Service "taken" is claimed by both "other-pack/notes" and "memos-pack/memos"',
    ],
    [
      'its content is another pack’s',
      () => {
        const dir = build();
        const index = { version: 1, packId: 'other-pack', entries: [] };
        fs.writeFileSync(path.join(dir, PACK_LAYOUT.contentDir, 'content.json'), JSON.stringify(index));
        reseal(dir);
      },
      'other-pack',
    ],
    [
      'nothing says whether the pack is on',
      () => fs.writeFileSync(resolveAppEnvironment().installedPacksFile, '{'),
      'installed-packs.json',
    ],
  ])('leaves the one before running: %s', async (_what, put, problem) => {
    const before = registry.loadedPacks();
    put();
    await expect(reload()).rejects.toThrow(problem);
    expect(registry.loadedPacks()).toEqual(before);
    expect(registry.loadProblem(ID)).toBeUndefined();
    expect(did).toEqual([]);
    expect(told()).toEqual([]);
  });
});
