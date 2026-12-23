// The app's start over the pack it ships, which is installed into the data dir and loaded from there like every pack
// (`npm run build:default-setup` writes the build it is installed from). A packaged app's api bundle carries no pack's
// backend, so this is the path in a packaged build and from source alike.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getBridgedSdkSpecifiers } from '@apackdev/host/packs/runtime';
import { getDesignated } from '@apackdev/sdk/designations';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { beforeEach, expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { PACKAGES_DIR, useDataDir } from '../_support/data-dir.ts';
import { installPack } from '../_support/installed-pack.ts';

useDataDir('packaged-boot', { shipping: true });
beforeEach(() => fs.rmSync(resolveAppEnvironment().packsDir, { recursive: true, force: true }));

it('installs each shipped pack and loads its built runtime, with its systems and surfaces', async () => {
  await using app = await startApp();

  expect(app.packs.loadedPacks().map(({ id }) => id)).toContain('default-setup');
  expect(app.packs.surfaceIds()).toContain('default-setup/threads');
  expect(app.bus.getSystem('default-setup/threads')).toBeDefined();
});

// Loading the runtime finds a module the app gives no pack only when it is required as the file loads: one required
// later would fail in use
it('requires no @apackdev module that the app does not give a pack', () => {
  const runtime = fs.readFileSync(path.join(PACKAGES_DIR, 'default-setup', 'dist', 'runtime', 'index.cjs'), 'utf8');
  const required = new Set([...runtime.matchAll(/['"](@apackdev\/(?:sdk|ears|host|state)(?:\/[\w./-]+)?)['"]/g)].map((match) => match[1]!));
  const given = new Set(getBridgedSdkSpecifiers());

  expect(required).toContain('@apackdev/sdk/ears');
  expect([...required].filter((name) => !given.has(name) && !/\/fe(\/|$)/.test(name))).toEqual([]);
});

// The bug this covers: an installed pack claiming a role the shipped pack designates took it, because the
// shipped packs were still loading when the external ones registered. `loadAppPacks` holds the order, and
// here it is held over the real packs and the real `brain` designation rather than a fixture's role name
it("keeps a shipped pack's role when an installed pack claims it", async () => {
  await installPack(
    {
      id: 'role-taker',
      name: 'role-taker',
      version: '1.0.0',
      features: { taker: { description: 'Feature declaration fixture.', designation: 'brain' } },
    },
    `{ features: { taker: { designation: 'brain' } } }`,
  );

  await using app = await startApp();

  expect(getDesignated('brain')).toBe('default-setup/brain');
  expect(app.packs.loadedPacks().map(({ id }) => id)).toEqual(['default-setup']);
  expect(app.packs.loadProblem('role-taker')).toContain('brain');
});
