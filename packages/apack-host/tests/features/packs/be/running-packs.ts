// The packs feature as the app runs it, over a data dir of its own: sources of a pack to install, releases to download,
// and a bus that records what it is told. What a window sees of it is what the feature's views show.
import fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT } from '@apackdev/pack-format';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { DeclaredPacksView, PackListView, PacksAsks } from '../../../../src/features/packs/asks.ts';
import { createPacks } from '../../../../src/features/packs/be/index.ts';
import { createPackArchive, PACK_LAYOUT, stagePack } from '../../../../src/packs/layout.ts';
import { activatePack } from '../../../../src/packs/runtime/lifecycle.ts';
import { eventContractsFixture, sealBuild } from '../../../packs/runtime/build-fixture.ts';
import { registry } from '../../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../../host-features.ts';

export const PACK_ID = 'reinstall-pack';

let userDataDir: string;

/** Gives each case of the file a data dir of its own, and takes out after it the pack it installed. Answers the dir */
export function useDataDir(): () => string {
  let before: { env?: string; userDataDir?: string };
  beforeEach(() => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-feature-'));
    before = { env: process.env.APACK_ENV, userDataDir: process.env.APACK_USER_DATA_DIR };
    process.env.APACK_ENV = 'test';
    process.env.APACK_USER_DATA_DIR = userDataDir;
  });
  afterEach(() => {
    if (registry.getPackRegistration(PACK_ID)) registry.unregisterPack(PACK_ID);
    registry.clearLoadProblem(PACK_ID);
    registry.catalog.setAppPackSources({ sources: [], problems: [] });
    if (before.env === undefined) delete process.env.APACK_ENV;
    else process.env.APACK_ENV = before.env;
    if (before.userDataDir === undefined) delete process.env.APACK_USER_DATA_DIR;
    else process.env.APACK_USER_DATA_DIR = before.userDataDir;
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });
  return () => userDataDir;
}

/** The directory `apack pack build` would leave, at `version`. `failsImport` gives it compiled content that can't be applied */
export function packSource(version: string, { failsImport = false, id = PACK_ID, runtime = '', manifest = {} } = {}): string {
  const dir = path.join(userDataDir, 'source');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'dist', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'dist', 'types'), { recursive: true });
  const declared = { id, name: 'Reinstall Pack', version, ...manifest };
  const declarationRevision = _declarationRevision(declared);
  fs.writeFileSync(path.join(dir, 'apack.json'), JSON.stringify(declared));
  fs.writeFileSync(
    path.join(dir, 'dist', 'runtime', 'index.cjs'),
    `module.exports = { registration: { id: ${JSON.stringify(id)} } };\n${runtime}
if (module.exports.registration) module.exports.registration.declarationRevision = '${declarationRevision}';`,
  );
  fs.writeFileSync(
    path.join(dir, 'dist', PACK_LAYOUT.snapshot),
    JSON.stringify({
      declarationRevision,
      format: PACK_SNAPSHOT_FORMAT,
      manifest: declared,
      eventContracts: eventContractsFixture(declared),
      types: { entities: {}, relKinds: {}, roles: {} },
      entityDestinations: {},
      facades: {},
    }),
  );
  fs.writeFileSync(path.join(dir, 'dist', PACK_LAYOUT.feEntry), 'export {};');
  if (failsImport) {
    // Compiled data with no content.json: the applier can't tell whose records these are, so applying fails
    fs.mkdirSync(path.join(dir, 'dist', 'runtime', 'content'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'runtime', 'content', 'flows.content.json'), '[]');
  }
  sealBuild(dir);
  return dir;
}

/** A GitHub release of `source`, served to `fetch` from memory, with its published checksum */
export async function stubRelease(source: string) {
  const stage = path.join(userDataDir, 'stage');
  fs.rmSync(stage, { recursive: true, force: true });
  stagePack(source, stage);
  const { file, sha256 } = await createPackArchive(stage, path.join(userDataDir, 'release'));
  const name = path.basename(file);
  const assets = [
    { name, browser_download_url: `https://example.test/${name}` },
    { name: `${name}.sha256`, browser_download_url: `https://example.test/${name}.sha256` },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify({ assets }), { status: 200 });
      if (url.endsWith('.sha256')) return new Response(`${sha256}  ${name}\n`, { status: 200 });
      return new Response(fs.readFileSync(file), { status: 200 });
    }),
  );
  return sha256;
}

/** Starts a pack that is installed, as boot does */
export function start(packId = PACK_ID): void {
  expect(activatePack(registry, packId, { send: () => {} })).toBe(true);
}

/**
 * The packs feature running on a bus that records what it is told, once a window has been shown the packs. A bus told
 * to `deferStops` holds each teardown's completion in `stops`, as a real one does until the pack's systems have stopped.
 */
export async function runPacks({ deferStops = false } = {}) {
  const told: string[] = [];
  const stops: Array<() => void> = [];
  const send = ({ type, afterStop }: { type: string; afterStop?: () => void }) => {
    told.push(type);
    if (!afterStop) return;
    if (deferStops) stops.push(afterStop);
    else afterStop();
  };
  const host = runHostFeatures(registry, { packs: createPacks(registry, { send }) });
  const list = host.follow('packs', 'list');
  const catalog = host.follow('packs', 'catalog');
  await Promise.resolve();
  const listed = (id = PACK_ID) => (list.last() as PackListView).packs.find((pack) => pack.id === id);
  const ask = (name: keyof PacksAsks, args: object = {}, options?: { signal?: AbortSignal }) => host.ask('packs', name, args, options);
  return {
    /** The types of the events the bus was sent */
    told,
    stops,
    ask,
    /** The pack as a window lists it, if it does */
    listed,
    /** The pack as a window lists it once the packs directory has been read again */
    async readAgain(id = PACK_ID) {
      expect(await ask('refresh')).toMatchObject({ ok: true });
      return listed(id);
    },
    /** Whether a window was shown the pack running, each time it was shown which packs run */
    ran: () =>
      catalog.updates.map((update) => {
        if (!update.ok) throw new Error(update.error);
        return (update.value as DeclaredPacksView).running.some((pack) => pack.id === PACK_ID);
      }),
    [Symbol.dispose]: () => host[Symbol.dispose](),
  };
}

export const placed = (version: string) => ({ ok: true, value: { packId: PACK_ID, version } });
export const refused = (message: string | RegExp) => ({
  ok: false,
  failure: { kind: 'refused', message: typeof message === 'string' ? expect.stringContaining(message) : expect.stringMatching(message) },
});
export const busy = { ok: false, failure: { kind: 'busy', message: expect.stringContaining('in progress') } };
