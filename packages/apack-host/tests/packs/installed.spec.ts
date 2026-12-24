import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import {
  forgetPacksExcept,
  packRecord,
  readInstalledPacks,
  recordApplyOutcomes,
  recordInstalled,
  recordUpdateCheck,
  recordUpdateInstalled,
  setPackEnabled,
  writeInstalledPacks,
} from '../../src/packs/installed.ts';

const rows = [
  { id: 'app-one', enabled: true, installedFrom: 'a/one' },
  { id: 'app-two', enabled: false, installedFrom: 'a/two' },
];
let root: string;
let file: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'installed-packs-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', root);
  file = resolveAppEnvironment().installedPacksFile;
  expect(writeInstalledPacks(rows)).toBe(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it.each([
  ['enablement', () => setPackEnabled('app-one', false)],
  [
    'content',
    () =>
      recordApplyOutcomes(
        new Map([
          ['app-one', 'content failed'],
          ['app-two', 'another failure'],
        ]),
      ),
  ],
  ['update', () => recordUpdateCheck('app-one', { availableVersion: '1.2.3' })],
  ['boot pruning', () => forgetPacksExcept(new Set(['app-one']))],
] as const)('refuses the %s mutation when its read fails once', (_change, mutate) => {
  const read = fs.readFileSync;
  const original = read(file);
  let fail = true;
  vi.spyOn(fs, 'readFileSync').mockImplementation((target, options) => {
    if (target === file && fail) {
      fail = false;
      throw Object.assign(new Error('read refused'), { code: 'EIO' });
    }
    return read(target, options);
  });
  syncBuiltinESMExports();
  expect(mutate()).toBe(false);
  expect(fail).toBe(false);
  expect(read(file)).toEqual(original);
});

it('uses the read itself to distinguish a missing file from an inconclusive existence check', () => {
  const exists = fs.existsSync;
  vi.spyOn(fs, 'existsSync').mockImplementation((target) => target !== file && exists(target));
  syncBuiltinESMExports();
  expect(setPackEnabled('app-one', false)).toBe(true);
  expect(readInstalledPacks(file, { strict: true })).toEqual([{ ...rows[0], enabled: false }, rows[1]]);
  fs.unlinkSync(file);
  expect(readInstalledPacks(file, { strict: true })).toEqual([]);
  expect(setPackEnabled('app-one', false)).toBe(true);
  expect(readInstalledPacks(file, { strict: true })).toEqual([{ id: 'app-one', enabled: false }]);
});

it.each([
  '{',
  JSON.stringify({ packs: [...rows, rows[0]] }),
  JSON.stringify({ packs: [rows[0], { ...rows[1], enabled: 0 }] }),
  JSON.stringify({ packs: [rows[0], { ...rows[1], availableTag: {} }] }),
])('refuses to overwrite invalid records %s', (original) => {
  fs.writeFileSync(file, original);
  expect(setPackEnabled('app-one', false)).toBe(false);
  expect(fs.readFileSync(file, 'utf8')).toBe(original);
});

it('has what an update check found until that update is installed, and where to install the next from', () => {
  recordInstalled('new-one', 'owner/new-one');
  recordUpdateCheck('new-one', { availableVersion: '2.0.0', availableTag: 'v2.0.0', updateCheckError: undefined });
  expect(packRecord('new-one')).toMatchObject({ enabled: true, installedFrom: 'owner/new-one', availableVersion: '2.0.0' });
  recordUpdateInstalled('new-one');
  expect(packRecord('new-one')).toMatchObject({ installedFrom: 'owner/new-one' });
  expect(packRecord('new-one').availableVersion).toBeUndefined();
});
