// Which packs a packs folder has, each with its build or with why that can't be read, and what the app recorded of them.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { _appDirOf } from '@apackdev/sdk/utils';
import type { PackManifest } from '@apackdev/sdk/framework';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverPacks, installedPacks, readInstalledPackBuilds } from '../../src/packs/discovery.ts';
import { writeInstalledPacks } from '../../src/packs/installed.ts';
import { writeBuild } from '../../src/testing/builds.ts';

startTestRuntime({ appVersion: '1.0.0' });

let userDataDir: string;
let packsDir: string;
beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-discovery-'));
  packsDir = path.join(_appDirOf(userDataDir), 'packs');
  fs.mkdirSync(packsDir, { recursive: true });
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', userDataDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

const install = (id: string, version = '1.0.0', folder = id) => writeBuild(path.join(packsDir, folder), testPack({ id, version }).manifest);
const problems = () => readInstalledPackBuilds(packsDir).map(({ id, problem }) => [id, problem]);

describe('a folder of the packs folder', () => {
  it('is a pack though its build can’t be read, unless it is hidden: that one isn’t in place yet', () => {
    fs.mkdirSync(path.join(packsDir, 'broken'));
    fs.mkdirSync(path.join(packsDir, '.candidate'));
    expect(problems()).toEqual([['broken', expect.any(String)]]);
  });

  it('is of the pack it is named after', () => {
    install('other-pack', '1.0.0', 'local-pack');
    expect(problems()).toEqual([['local-pack', 'The folder "local-pack" contains another pack, "other-pack"']]);
    expect(discoverPacks(packsDir)).toEqual([]);
  });

  it('is refused by itself for a setting of which the default can’t be one', () => {
    install('healthy-pack');
    const { manifest } = testPack({ id: 'broken-pack' });
    const settings: PackManifest['settings'] = {
      prefs: {
        title: 'Preferences',
        schema: { type: 'object', properties: { limit: { type: 'integer' } }, required: ['limit'], additionalProperties: false },
        defaults: { limit: 'many' },
      },
    };
    writeBuild(path.join(packsDir, 'broken-pack'), { ...manifest, settings });
    expect(problems()).toEqual([
      ['broken-pack', expect.stringContaining('limit')],
      ['healthy-pack', undefined],
    ]);
  });
});

describe('an installed pack', () => {
  const recorded = () => installedPacks().map(({ manifest: { version }, record }) => ({ version, ...record }));

  it('is on until the record says otherwise, and none is needed', () => {
    install('memo-pack');
    install('scribble-pack');
    writeInstalledPacks([{ id: 'memo-pack', enabled: false }]);
    expect(recorded()).toMatchObject([
      { id: 'memo-pack', enabled: false },
      { id: 'scribble-pack', enabled: true },
    ]);
  });

  it('has the version of its build and the rest of its record, so that one installed outside the app keeps where it updates from', () => {
    const record = { id: 'memo-pack', enabled: true, installedFrom: 'acme/memo-pack', installedAt: '2020-01-01T00:00:00.000Z' };
    install('memo-pack');
    writeInstalledPacks([record]);
    install('memo-pack', '2.0.0');
    expect(recorded()).toMatchObject([{ version: '2.0.0', ...record }]);
  });
});
