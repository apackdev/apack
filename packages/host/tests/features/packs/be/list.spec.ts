// The packs as Settings lists them: what each declares, whether it runs, and what is wrong with one that doesn't.
import fs from 'node:fs';
import * as path from 'node:path';
import { PACK_SNAPSHOT_FORMAT } from '../../../../src/pack-format/index.ts';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { describe, expect, it, vi } from 'vitest';
import { savePackEnabled } from '../../../../src/packs/installed.ts';
import { installPackFromLocal } from '../../../../src/packs/installer.ts';
import { PACK_LAYOUT, readPackBuild } from '../../../../src/packs/layout.ts';
import { activatePack } from '../../../../src/packs/runtime/lifecycle.ts';
import { loadAppPacks } from '../../../../src/packs/runtime/loader.ts';
import { reloadPackById } from '../../../../src/packs/runtime/reload.ts';
import { reseal } from '../../../../src/testing/builds.ts';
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

  expect(await packs.readAgain()).toMatchObject({ manifest: { version: '1.0.0' }, enabled: true, updatesWith: 'user' });
});

describe('what a pack declares, whether or not it runs', () => {
  it.each(['disabled', 'activation-failed'])('is listed of a pack that is %s, running none of its code for it', async (kind) => {
    const marker = path.join(dataDir(), 'executed');
    const source = packSource('1.0.0', {
      definition: `features: { notes: defineFeature({ description: 'Notes', entities: { Memo: entity({ title: text() }) } }) },`,
      prologue: `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'yes'); throw new Error('Do not activate');`,
    });
    const { dir } = await installPackFromLocal(source);
    const { manifest } = readPackBuild(dir);
    savePackEnabled(PACK_ID, kind !== 'disabled');
    if (kind === 'activation-failed') {
      expect(activatePack(registry, PACK_ID, noBus)).toBe(false);
      expect(registry.loadProblem(PACK_ID)).toContain('Do not activate');
      fs.rmSync(marker);
    }
    using packs = await runPacks();
    expect(await packs.readAgain()).toMatchObject({ name: 'Reinstall Pack', manifest, dir, enabled: kind !== 'disabled' });
    expect(manifest.features.notes?.entities, 'which says what it stores').toHaveProperty('Memo');
    expect(packs.ran().at(-1)).toBe(false);
    expect(fs.existsSync(marker)).toBe(false);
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
        manifest: { version: '1.0.0' },
        loadProblem: expect.stringContaining("its build can't be read"),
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
      loadProblem: expect.stringContaining("its build can't be read"),
    });
    expect(pack!.manifest).toBeUndefined();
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
    reseal(installedDir());
    loadAppPacks(registry);
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();

    using packs = await runPacks();
    expect(packs.listed()).toMatchObject({
      enabled: true,
      loadProblem: `its build can't be read: it was built with a newer version of apack (format ${PACK_SNAPSHOT_FORMAT + 1}), and this version reads format ${PACK_SNAPSHOT_FORMAT}. Update apack to use it.`,
    });

    fs.writeFileSync(snapshotFile(), accepted);
    reseal(installedDir());
    await reloadPackById(registry, PACK_ID, noBus);

    // Nobody asked for the list again: the pack that runs is what changed it
    expect(packs.listed()).toMatchObject({ enabled: true, loadProblem: undefined });
    expect(packs.ran().at(-1)).toBe(true);
  });

  it('is listed with why after it is disabled too', async () => {
    await installPackFromLocal(packSource('1.0.0'));
    fs.writeFileSync(snapshotFile(), JSON.stringify({}));
    reseal(installedDir());
    expect(activatePack(registry, PACK_ID, noBus)).toBe(false);

    using packs = await runPacks();
    const why = /^its build can't be read: it was built with an older version of apack \(no format\)/;
    expect(packs.listed()?.loadProblem).toMatch(why);

    expect(await packs.ask('toggleEnabled', { packId: PACK_ID })).toEqual({ ok: true, value: { enabled: false } });

    expect(packs.listed()).toMatchObject({ enabled: false, loadProblem: expect.stringMatching(why) });
    expect(registry.getPackRegistration(PACK_ID)).toBeNull();
  });
});
