// The packs as the Packs view lists them: what each declares, whether it runs, and what is wrong with one that doesn't.
import fs from 'node:fs';
import * as path from 'node:path';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT } from '@apackdev/pack-format';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { describe, expect, it, vi } from 'vitest';
import { setPackEnabled } from '../../../../src/packs/installed.ts';
import { installPackFromLocal } from '../../../../src/packs/installer.ts';
import { PACK_LAYOUT, readPackBuild } from '../../../../src/packs/layout.ts';
import { activatePack } from '../../../../src/packs/runtime/lifecycle.ts';
import { loadAppPacks } from '../../../../src/packs/runtime/loader.ts';
import { reloadPackById } from '../../../../src/packs/runtime/reload.ts';
import { eventContractsFixture, sealPack, writeInstalledPackFixture } from '../../../packs/runtime/build-fixture.ts';
import { registry } from '../../../packs/runtime/test-host.ts';
import { PACK_ID, packSource, runPacks, useDataDir } from './running-packs.ts';

const dataDir = useDataDir();
const noBus = { send: () => {} };
const installedDir = (id = PACK_ID) => path.join(resolveAppEnvironment().packsDir, id);

it('is shown without reading the packs directory, which is read when asked', async () => {
  const read = vi.spyOn(registry, 'refreshCatalog');
  using packs = await runPacks();
  expect(packs.listed()).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  await packs.ask('refresh');
  expect(read).toHaveBeenCalledOnce();
  read.mockRestore();
});

// The packs directory is what makes a pack installed. `apack pack install` and `apack pack dev` write it and
// never installed-packs.json, so a pack with no row is the ordinary case, not a broken one.
it('has a pack nothing is recorded about, enabled', async () => {
  using packs = await runPacks();
  await installPackFromLocal(packSource('1.0.0'));
  expect(fs.existsSync(resolveAppEnvironment().installedPacksFile)).toBe(false);

  expect(await packs.readAgain()).toMatchObject({ version: '1.0.0', enabled: true, updatesWith: 'user' });
});

describe('what a pack declares, whether or not it runs', () => {
  it('says what is wrong with the pack one depends on, until it is put right', async () => {
    const provider = installedDir('starter-a');
    writeInstalledPackFixture(installedDir(), {
      id: PACK_ID,
      name: 'Dependent pack',
      version: '1.0.0',
      dependencies: { 'starter-a': 'github:owner/starter ^1.0.0' },
    });
    writeInstalledPackFixture(installedDir('starter-b'), {
      id: 'starter-b',
      name: 'Alternate starter',
      version: '1.0.0',
      features: { welcome: { description: 'Alternate starter feature.', designation: 'starter' } },
    });
    using packs = await runPacks();
    const problems = async () => (await packs.readAgain())!.dependencyProblems;
    try {
      expect(await problems()).toEqual(['Requires starter-a (^1.0.0). Install the named pack.']);
      writeInstalledPackFixture(provider, { id: 'starter-a', name: 'Original starter', version: '2.0.0' });
      expect(await problems()).toEqual(['Requires starter-a (^1.0.0). Installed version 2.0.0 is incompatible.']);
      expect(setPackEnabled('starter-a', false)).toBe(true);
      expect(await problems()).toEqual(['Requires starter-a (^1.0.0). Installed version 2.0.0 is incompatible.']);
      writeInstalledPackFixture(provider, { id: 'starter-a', name: 'Original starter', version: '1.1.0' });
      expect(await problems()).toEqual(['Requires starter-a (^1.0.0). Enable the installed pack.']);
      expect(setPackEnabled('starter-a', true)).toBe(true);
      registry.recordLoadProblem('starter-a', 'Its engine failed to initialize.');
      expect(await problems()).toEqual([
        'Requires starter-a (^1.0.0). The installed pack failed to load. Its engine failed to initialize.',
      ]);
      registry.clearLoadProblem('starter-a');
      expect(await problems()).toEqual([]);
      fs.rmSync(path.join(provider, PACK_LAYOUT.integrity));
      expect(await problems()).toEqual(['Requires starter-a (^1.0.0). Its installed build is unavailable.']);
    } finally {
      registry.clearLoadProblem('starter-a');
    }
  });

  it.each(['disabled', 'activation-failed'])('is listed of a pack that is %s, running none of its code', async (kind) => {
    const references = {
      types: { note: { category: 'notes', icon: 'NotebookText', svgElements: [] } },
      categories: { notes: { label: 'Notes', icon: 'NotebookText', useItems: 'src/references.ts#useItems' } },
    };
    const dir = installedDir();
    const manifest = {
      id: PACK_ID,
      name: 'Declared pack',
      version: '1.0.0',
      data: { relations: { parent: {} } },
      features: {
        notes: {
          description: 'Feature declaration fixture.',
          entities: { Memo: {} },
          designation: 'notes',
          system: { entry: 'src/system.ts' },
          surface: { label: 'Fixture', state: 'src/surface.ts' },
          references,
          services: { notesApi: 'src/api.ts#notesApi' },
        },
      },
      extensions: { services: { packApi: 'src/api.ts#packApi' }, artifacts: { memo: { icon: 'File' } } },
      migrations: { pack: { '1.0.0': { description: 'Create notes', up: 'src/migration.ts#up' } } },
      lifecycle: { onInit: 'src/hooks.ts#onInit' },
    };
    fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'types'));
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.manifest), JSON.stringify(manifest));
    fs.writeFileSync(
      path.join(dir, PACK_LAYOUT.snapshot),
      JSON.stringify({
        format: PACK_SNAPSHOT_FORMAT,
        declarationRevision: _declarationRevision(manifest),
        manifest,
        eventContracts: eventContractsFixture(manifest),
        types: { entities: {}, relKinds: {}, roles: {} },
        entityDestinations: {},
        facades: {},
      }),
    );
    const marker = path.join(dataDir(), 'executed');
    fs.writeFileSync(
      path.join(dir, PACK_LAYOUT.runtimeEntry),
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'yes'); throw new Error('Do not activate');`,
    );
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.feEntry), 'throw new Error("Do not activate frontend");');
    sealPack(dir);
    expect(() => readPackBuild(dir)).not.toThrow();
    setPackEnabled(PACK_ID, kind !== 'disabled');
    if (kind === 'activation-failed') {
      expect(activatePack(registry, PACK_ID, noBus)).toBe(false);
      expect(registry.loadProblem(PACK_ID)).toContain('Do not activate');
    }
    using packs = await runPacks();
    expect(await packs.readAgain()).toMatchObject({
      name: 'Declared pack',
      version: '1.0.0',
      enabled: kind !== 'disabled',
      entities: { Memo: 'Memo' },
      entityCount: 1,
      relKinds: { PARENT: 'parent' },
      roles: {},
      hasFrontend: true,
      systems: [`${PACK_ID}/notes`],
      services: ['packApi', 'notesApi'],
      artifacts: ['memo'],
      migrationCount: 1,
      lifecycleHooks: ['onInit'],
      features: [
        {
          id: 'notes',
          description: manifest.features.notes.description,
          designation: 'notes',
          hasSystem: true,
          surface: manifest.features.notes.surface,
          references,
          services: ['notesApi'],
        },
      ],
    });
    expect(packs.ran().at(-1)).toBe(false);
    expect(fs.existsSync(marker)).toBe(kind === 'activation-failed');
  });

  it('stays what was accepted when what replaces it is refused, with why in view as soon as it changes', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    registry.refreshCatalog(resolveAppEnvironment().packsDir);
    fs.writeFileSync(
      path.join(installedDir(), PACK_LAYOUT.manifest),
      JSON.stringify({ id: PACK_ID, name: 'Unaccepted', version: '9.0.0' }),
    );
    using packs = await runPacks();
    const observations: Array<string | undefined> = [];
    const stop = registry.catalog.onChanged(() => observations.push(registry.loadProblem(PACK_ID)));
    try {
      const pack = await packs.readAgain();
      expect(pack).toMatchObject({
        name: 'Reinstall Pack',
        version: '1.0.0',
        loadProblem: expect.stringContaining('declarations were refused'),
      });
      expect(observations).toEqual([pack!.loadProblem]);
    } finally {
      stop();
    }
  });

  it('is not taken from an installation that cannot be read, which is listed by its directory', async () => {
    fs.mkdirSync(installedDir(), { recursive: true });
    fs.writeFileSync(path.join(installedDir(), PACK_LAYOUT.manifest), '{');
    using packs = await runPacks();
    const pack = await packs.readAgain();
    expect(pack).toMatchObject({
      id: PACK_ID,
      name: PACK_ID,
      enabled: true,
      loadProblem: expect.stringContaining('declarations were refused'),
    });
    expect(pack!.version).toBeUndefined();
  });
});

// The app skips an installed pack it can't load and boots on. The pack is still installed and enabled, so the Packs
// view lists it, and has to say why it isn't running rather than show it as enabled.
describe('an installed pack the app could not load', () => {
  const snapshotFile = () => path.join(installedDir(), PACK_LAYOUT.snapshot);

  it('is listed with why, until a load of it succeeds', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    const accepted = fs.readFileSync(snapshotFile());
    // A build another apack made: what an app update leaves an installed pack as
    fs.writeFileSync(snapshotFile(), JSON.stringify({ format: PACK_SNAPSHOT_FORMAT + 1 }));
    sealPack(installedDir());
    loadAppPacks(registry);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();

    using packs = await runPacks();
    expect(packs.listed()).toMatchObject({
      enabled: true,
      loadProblem: `its declarations were refused: its snapshot is format ${PACK_SNAPSHOT_FORMAT + 1}, written by a newer apack CLI; this apack reads format ${PACK_SNAPSHOT_FORMAT}. Update apack to use it`,
    });

    fs.writeFileSync(snapshotFile(), accepted);
    sealPack(installedDir());
    await reloadPackById(registry, PACK_ID, noBus);

    // Nobody asked for the list again: the pack that runs is what changed it
    expect(packs.listed()).toMatchObject({ enabled: true, loadProblem: undefined });
    expect(packs.ran().at(-1)).toBe(true);
  });

  it('is listed with why after it is disabled too', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    fs.writeFileSync(snapshotFile(), JSON.stringify({}));
    sealPack(installedDir());
    expect(activatePack(registry, PACK_ID, noBus)).toBe(false);

    using packs = await runPacks();
    const why = /^its declarations were refused: its snapshot is format \(none\), written by an older apack CLI/;
    expect(packs.listed()?.loadProblem).toMatch(why);

    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toEqual({ ok: true, value: { enabled: false } });

    expect(packs.listed()).toMatchObject({ enabled: false, loadProblem: expect.stringMatching(why) });
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
  });
});
