// A pack that starts and stops while the app runs, and one that is put in the place of another: who is told, in which order,
// and what is left when it can't be.
import { registry } from './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { _appDirOf } from '@apackdev/sdk/env';
import { onLog } from '@apackdev/sdk/logger';
import { resetTestData } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { appliedContent, appState } from '../../../src/app-state/index.ts';
import { installPackFromLocal } from '../../../src/packs/installer.ts';
import { readPackBuild } from '../../../src/packs/layout.ts';
import { acceptInstalledPack, activatePack, teardownPack } from '../../../src/packs/runtime/lifecycle.ts';
import { runnablePack, writeBuild } from '../../../src/testing/builds.ts';

const ID = 'memos-pack';

let tmp: string;
/** What the pack did, in order */
let did: string[];
const bus = { send: vi.fn() };
const told = () => bus.send.mock.calls.map(([{ type }]) => type as string);
const packsDir = () => path.join(_appDirOf(tmp), 'packs');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-lifecycle-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', tmp);
  vi.stubGlobal('memosDid', (did = []));
  resetTestData();
  bus.send.mockReset();
  bus.send.mockImplementation((event) => event.afterStop?.());
});
afterEach(() => {
  if (registry.getPackRegistration(ID)) registry.unregisterPack(ID);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** The folder of a pack with its build: a feature with a system, content and a migration */
function source({ version = '1.0.0', feature = 'memos', onInit = '', prologue = '' } = {}): string {
  const root = path.join(tmp, 'source');
  const { manifest, files } = runnablePack({
    version,
    prologue,
    definition: `{
      id: '${ID}', name: 'Memos', onInit() { ${onInit} }, onShutdown() { globalThis.memosDid.push('${version} ends'); },
      features: {
        ${feature}: defineFeature({
          description: 'Memos', entities: { Memo: entity({ title: text() }) }, system: state()({ data: {}, on: { PING: () => undefined } }),
        }),
      },
      content: { memos: { path: './src/content/memos', format: { format: 'json', entity: 'Memo', identity: ['title'] } } },
      migrations: { pack: { '1.0.0': { description: 'memos', up: () => void globalThis.memosDid.push('migrates') } } },
    }`,
  });
  writeBuild(path.join(root, 'dist'), manifest, { files });
  return root;
}
const install = (root = source()) => installPackFromLocal(root, packsDir());
const activate = () => activatePack(registry, ID, bus as never);

describe('a pack that is switched on', () => {
  it('is brought up to date, then the running systems are told of it, and then its own start', async () => {
    await install();
    expect(activate()).toBe(true);
    expect(did).toEqual(['migrates']);
    expect(appState.get().packVersions).toEqual({ [ID]: '1.0.0' });
    expect(appliedContent.get(ID).revision).not.toBe('');
    expect(bus.send.mock.calls.map(([event]) => event)).toEqual([
      { type: 'PACK_CHANGED', packId: ID },
      { type: 'ACTIVATE_PACK', packId: ID, systemIds: [`${ID}/memos`] },
    ]);
  });

  it('has nothing to do again of what it did before it was switched off', async () => {
    await install();
    activate();
    await teardownPack(registry, ID, bus as never);
    const { revision } = appliedContent.get(ID);
    expect(activate()).toBe(true);
    expect(did).toEqual(['migrates', '1.0.0 ends']);
    expect(appliedContent.get(ID).revision).toBe(revision);
  });

  it('stays in the catalog, with why it doesn’t run, when it can’t start', async () => {
    await install(source({ onInit: `throw new Error('its drawer is stuck');` }));
    expect(activate()).toBe(false);
    expect(registry.getPackRegistration(ID)).toBeNull();
    expect(registry.catalog.get(ID)).toMatchObject({ enabled: true });
    expect(registry.loadProblem(ID)).toBe('initialization failed: its drawer is stuck');
    expect(did).toEqual(['1.0.0 ends']);
    expect(told()).toEqual(['TEARDOWN_PACK', 'PACK_CHANGED']);
  });

  it('is no pack at all without a folder', () => {
    expect(activate()).toBe(false);
    expect(registry.loadProblem(ID)).toContain('pack directory not found');
    expect(told()).toEqual([]);
  });
});

describe('a pack that is stopped', () => {
  it('has its systems stopped first, and is gone by the time the others are told', async () => {
    await install();
    activate();
    bus.send.mockClear();
    const registered: Array<[type: string, isRegistered: boolean]> = [];
    bus.send.mockImplementation((event) => {
      registered.push([event.type, registry.getPackRegistration(ID) !== null]);
      event.afterStop?.();
    });
    await teardownPack(registry, ID, bus as never);
    expect(registered).toEqual([
      ['TEARDOWN_PACK', true],
      ['PACK_CHANGED', false],
    ]);
    expect(did).toContain('1.0.0 ends');
    expect(registry.loadProblem(ID)).toBeUndefined();
  });

  it('is stopped all the same when something that follows the packs fails', async () => {
    await install();
    activate();
    bus.send.mockClear();
    const errors: string[] = [];
    onTestFinished(onLog(({ level, message }) => void (level === 'error' && errors.push(message))));
    const stop = registry.catalog.onChanged(() => {
      throw new Error('a listener threw');
    });
    onTestFinished(stop);
    fs.rmSync(path.join(packsDir(), ID), { recursive: true });
    registry.refreshCatalog(packsDir());
    await teardownPack(registry, ID, bus as never);
    expect(registry.getPackRegistration(ID)).toBeNull();
    expect(told()).toEqual(['TEARDOWN_PACK', 'PACK_CHANGED']);
    expect(errors).toEqual(['A listener of the pack catalog failed']);
  });
});

describe('a pack that is put in the place of the one that runs', () => {
  /** Places another build as an install does, and answers what starts it */
  async function place(root: string): Promise<() => boolean> {
    let start: (() => boolean) | undefined;
    await installPackFromLocal(root, packsDir(), { accept: ({ id }) => void (start = acceptInstalledPack(registry, id, bus as never)) });
    return start!;
  }

  beforeEach(async () => {
    await install();
    activate();
    did.length = 0;
    bus.send.mockClear();
  });

  it.each([
    [true, '', ['TEARDOWN_PACK', 'RELOAD_PACK', 'PACK_CHANGED']],
    [false, `throw new Error('its drawer is stuck');`, ['TEARDOWN_PACK', 'TEARDOWN_PACK', 'PACK_CHANGED']],
  ])('has the systems of both dealt with, whether it can start (%s) or not', async (canStart, onInit, events) => {
    const [before] = registry.loadedPacks();
    const start = await place(source({ version: '2.0.0', feature: 'notes', onInit }));
    expect(registry.loadedPacks()[0].registrationId).not.toBe(before.registrationId);
    expect(did, 'the one before ends as the new one starts').toEqual([]);
    expect(start()).toBe(canStart);
    expect(did).toEqual(canStart ? ['1.0.0 ends'] : ['1.0.0 ends', '2.0.0 ends']);
    expect(told()).toEqual(events);
    expect(bus.send.mock.calls[1][0].systemIds).toEqual([`${ID}/memos`, `${ID}/notes`]);
    expect(readPackBuild(before.dir!).manifest.version).toBe('2.0.0');
    expect(registry.getRegisteredPackSystemIds(ID)).toEqual(canStart ? [`${ID}/notes`] : []);
  });

  it('is refused when its code is, and the one before runs on from the files it had', async () => {
    const before = registry.loadedPacks();
    const build = readPackBuild(before[0].dir!);
    await expect(place(source({ version: '2.0.0', prologue: `throw new Error('no such luck');` }))).rejects.toThrow('no such luck');
    expect(readPackBuild(before[0].dir!)).toEqual(build);
    expect(registry.loadedPacks()).toEqual(before);
    expect(registry.loadProblem(ID)).toBeUndefined();
    expect([...did, ...told()]).toEqual([]);
  });
});
