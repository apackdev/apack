import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import {
  recordHostCompatibility,
  readInstalledPacks,
  writeInstalledPacks,
  recordUserInstall,
  type installPackFromGitHub,
} from '@apackdev/host/packs';
import { findDatabaseWriter, publishRunningApp } from '@apackdev/host/database';
import { upgradePack } from '../../src/commands/pack-upgrade';

it('pins the selected tag, validates before replacement, and records only a successful upgrade', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-upgrade-'));
  try {
    const context = resolveAppEnvironment({ env: 'production', userDataDir: root });
    const dir = path.join(context.packsDir, 'demo');
    fs.mkdirSync(dir, { recursive: true });
    const manifest = { id: 'demo', name: 'Demo', version: '1.0.0', features: {} };
    fs.writeFileSync(path.join(dir, 'apack.json'), JSON.stringify(manifest));
    recordHostCompatibility(root, { version: '0.4.0', packFormat: 1 });
    const previous = {
      id: 'demo',
      enabled: false,
      updatesWith: 'user' as const,
      installedFrom: 'owner/repo@v1.0.0',
      installedAt: '2026-01-01T00:00:00.000Z',
      lastError: 'content failed',
    };
    writeInstalledPacks([previous], context.installedPacksFile);
    const find = vi.fn().mockResolvedValue({ version: '1.1.0', tag: 'release-1.1' });
    let incoming = { ...manifest, version: '1.1.0' };
    const install = vi.fn<typeof installPackFromGitHub>(async (source, _dir, options) => {
      options?.beforePlace?.(incoming);
      fs.writeFileSync(path.join(dir, 'apack.json'), JSON.stringify(incoming));
      // GitHub placement records the chosen release before invoking any caller's acceptance hook.
      if (options?.installedPacksFile) recordUserInstall(options.installedPacksFile, incoming.id, source);
      const result = {
        id: 'demo',
        name: 'Demo',
        version: incoming.version,
        dir,
        missingDependencies: [],
        integrity: { formatVersion: 1, id: 'demo', version: incoming.version, files: {} },
      };
      options?.accept?.(result);
      return result;
    });
    incoming = { ...incoming, id: 'wrong' };
    await expect(upgradePack(context, 'demo', { find, install })).rejects.toThrow('Expected external pack');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'apack.json'), 'utf8')).version).toBe('1.0.0');
    expect(findDatabaseWriter(root)).toBeNull();
    incoming = { ...incoming, id: 'demo' };
    const running = publishRunningApp(root);
    try {
      await expect(upgradePack(context, 'demo', { find, install })).rejects.toThrow('Quit the app');
    } finally {
      running();
    }
    const incompatible = vi.fn(async (_source, _dir, options) => {
      options?.beforePlace?.({ ...incoming, dependencies: { missing: '^1.0.0' } });
      throw new Error('must not reach placement');
    }) as typeof installPackFromGitHub;
    await expect(upgradePack(context, 'demo', { find, install: incompatible })).rejects.toThrow('Install a compatible missing');
    const dependentDir = path.join(context.packsDir, 'dependent');
    fs.mkdirSync(dependentDir);
    fs.writeFileSync(
      path.join(dependentDir, 'apack.json'),
      JSON.stringify({
        id: 'dependent',
        name: 'Dependent',
        version: '1.0.0',
        features: {},
        dependencies: { demo: '~1.0.0' },
      }),
    );
    await expect(upgradePack(context, 'demo', { find, install })).rejects.toThrow('dependent requires demo ~1.0.0');
    fs.rmSync(dependentDir, { recursive: true });
    const disabledDir = path.join(context.packsDir, 'disabled');
    fs.mkdirSync(disabledDir);
    fs.writeFileSync(
      path.join(disabledDir, 'apack.json'),
      JSON.stringify({ id: 'disabled', name: 'Disabled', version: '1.0.0', features: {} }),
    );
    writeInstalledPacks(
      [...readInstalledPacks(context.installedPacksFile), { id: 'disabled', enabled: false }],
      context.installedPacksFile,
    );
    const needsDisabled = vi.fn(async (_source, _dir, options) => {
      options?.beforePlace?.({ ...incoming, dependencies: { disabled: '^1.0.0' } });
      throw new Error('must not reach placement');
    }) as typeof installPackFromGitHub;
    await expect(upgradePack(context, 'demo', { find, install: needsDisabled })).rejects.toThrow('Install a compatible disabled');
    expect(readInstalledPacks(context.installedPacksFile).find((record) => record.id === 'demo')).toEqual(previous);
    expect(await upgradePack(context, 'demo', { find, install })).toEqual({ id: 'demo', version: '1.1.0', upgraded: true });
    expect(install).toHaveBeenLastCalledWith(
      'owner/repo@release-1.1',
      context.packsDir,
      expect.objectContaining({
        hostVersion: '0.4.0',
        packFormat: 1,
        installedPacksFile: context.installedPacksFile,
      }),
    );
    expect(install.mock.lastCall?.[2]).not.toHaveProperty('accept');
    expect(readInstalledPacks(context.installedPacksFile).find((record) => record.id === 'demo')).toEqual({
      ...previous,
      installedFrom: 'owner/repo@release-1.1',
    });
    find.mockResolvedValue(null);
    expect(await upgradePack(context, 'demo', { find, install })).toMatchObject({ upgraded: false });
    await expect(upgradePack(context, '../demo', { find, install })).rejects.toThrow('valid installed pack ID');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
