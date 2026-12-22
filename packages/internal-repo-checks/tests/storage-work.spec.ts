import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { releaseUrl } from '../../../scripts/lib/external-packages.mjs';
import {
  STORAGE_CASES,
  STORAGE_WORK_VERSION,
  STORAGE_INSTRUMENT,
  byteTable,
  readBudgets,
  storageDifferences,
  storageWork,
  validateReport,
  type StorageReport,
  type StorageWork,
} from '../../../scripts/lib/storage-work.ts';
import { installedReleases, measureStorage } from '../../../scripts/measure-storage.ts';

function samples(): StorageWork[] {
  return [...STORAGE_CASES].map(([name, { counts }]) => {
    const row = Object.fromEntries(counts.map((key) => [key, 0]));
    if ('readCalls' in row) row.readResponseBytes = 0;
    return { [name]: row };
  });
}

function fixture(commit = 'a'.repeat(40)): StorageReport {
  const target =
    `${process.platform}-${process.arch}` + (process.platform === 'win32' ? '-msvc' : process.platform === 'linux' ? '-gnu' : '');
  return {
    version: STORAGE_WORK_VERSION,
    instrument: STORAGE_INSTRUMENT,
    at: new Date().toISOString(),
    revision: '0'.repeat(40),
    dirty: false,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    dependencies: {
      elmdb: releaseUrl('elmdb', commit, 'elmdb'),
      '@elmdb/ears': releaseUrl('elmdb', commit, '@elmdb/ears'),
      [`@elmdb/binding-${target}`]: `https://github.com/spankyed/elmdb/releases/download/pkg-${commit}/elmdb-binding-${target}-0.1.0.tgz`,
      '@apackdev/state': releaseUrl('apack-state', 'b'.repeat(40), '@apackdev/state'),
    },
    ...storageWork(samples()),
  };
}

it('compares exact counts in registry order and shows raw and normalized observations separately', () => {
  const previous = fixture();
  const next = { ...fixture(), ...storageWork(samples().reverse()) };
  expect(storageDifferences(previous, next)).toEqual([]);
  next.work['tools.append-50'].priorEntryIds = 1225;
  next.work['direct.page-1'].readCalls = 2;
  next.readResponseBytes['direct.page-1'] = 2039;
  expect(storageDifferences(previous, next)).toEqual(['direct.page-1.readCalls  0 → 2', 'tools.append-50.priorEntryIds  0 → 1225']);
  next.work['writer.resume-100'].readCalls = 502;
  next.readResponseBytes['writer.resume-100'] = 1776500;
  const repeat = structuredClone(next);
  repeat.readResponseBytes['writer.resume-100'] += 10;
  expect(storageDifferences(next, repeat)).toEqual([]);
  expect(byteTable(repeat, next).join('\n')).toContain('1776500 (17765.0/tool) → 1776510 (17765.1/tool)');
  expect(readBudgets(repeat)).toEqual([]);
  repeat.readResponseBytes['direct.page-1'] = 7500;
  repeat.readResponseBytes['tools.append-100'] = 7365408;
  expect(readBudgets(repeat)).toEqual([
    'direct.page-1: 7500 read response bytes exceed 3072',
    'tools.append-100: 7365408 read response bytes exceed 2280400',
  ]);
});

it.each([
  ['direct.live-60', 24_000],
  ['direct.folded-60', 24_000],
  ['direct.blocks-10', 16_000],
  ['direct.blocks-40', 64_000],
  ['direct.data-blocks-10', 16_000],
  ['direct.data-blocks-40', 64_000],
] as const)('limits %s to a %i-byte read response', (name, ceiling) => {
  const report = fixture();
  expect(report.work).toHaveProperty([name]);
  report.work[name].readCalls = 1;
  report.readResponseBytes[name] = ceiling;
  validateReport(report);
  expect(readBudgets(report)).toEqual([]);
  report.readResponseBytes[name]++;
  expect(readBudgets(report)).toEqual([`${name}: ${ceiling + 1} read response bytes exceed ${ceiling}`]);
});

it('rejects fixture version 3 even when the comparison has all current counters', () => {
  expect(() => validateReport({ ...fixture(), version: 3 })).toThrow('versions differ');
});

it('refuses partial, duplicate and unknown measurements and missing or unsupported bytes', () => {
  const all = samples();
  expect(() => storageWork(all.slice(1))).toThrow('Missing storage workload');
  expect(() => storageWork([...all, all[0]])).toThrow('Duplicate storage workload');
  expect(() => storageWork([...all, { mystery: {} }])).toThrow('Unexpected storage workload');
  const row = all[0]['direct.page-1'];
  row.extra = 1;
  expect(() => storageWork(all)).toThrow('Unexpected counter');
  delete row.extra;
  row.readOps = 2;
  expect(() => storageWork(all)).toThrow('Read work without read calls');
  row.readCalls = 1;
  expect(() => storageWork(all)).toThrow('Inconsistent read response bytes');
  delete row.readResponseBytes;
  expect(() => storageWork(all)).toThrow('direct.page-1.readResponseBytes');
});

it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('refuses an invalid count of %s', (readOps) => {
  const data = fixture();
  data.work['direct.page-1'].readOps = readOps;
  expect(() => validateReport(data)).toThrow('direct.page-1.readOps');
});

it('shows different environments and pins between reports and refuses mixed releases within a report', () => {
  const previous = fixture();
  const next = fixture('d'.repeat(40));
  next.node = 'v24.0.1';
  validateReport(next);
  expect(storageDifferences(previous, next).map((change) => change.split(' ')[0])).toEqual([
    'node',
    'elmdb',
    '@elmdb/ears',
    Object.keys(next.dependencies)[2],
  ]);
  for (const name of Object.keys(next.dependencies)) {
    const dependencies = {
      ...next.dependencies,
      [name]: name === '@apackdev/state' ? 'https://example.org/file.tgz' : previous.dependencies[name],
    };
    expect(() => validateReport({ ...next, dependencies })).toThrow('matching elmdb');
  }
});

it.for([
  ['packages/sdk/index.js', 'elmdb'],
  ['packages/index.js', 'elmdb'],
  ['node_modules/@elmdb/index.js', 'elmdb'],
  ['node_modules/@elmdb/ears/dist/lmdb/database.js', 'elmdb'],
  ['packages/apack-sdk/dist/testing/index.js', '@elmdb/ears'],
  ['packages/apack-testing/dist/package/dist/harness.js', '@apackdev/state'],
  ['packages/default-setup/src/features/brain/be/system.ts', '@apackdev/state'],
])('refuses a shadow beside %s even when both lockfiles agree on %s', ([importer, name], { onTestFinished }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-install-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { dependencies } = fixture();
  const packages = Object.fromEntries(
    Object.entries(dependencies).map(([name, resolved]) => {
      const key = `node_modules/${name}`;
      fs.mkdirSync(path.join(dir, key), { recursive: true });
      fs.writeFileSync(path.join(dir, key, 'package.json'), JSON.stringify({ name }));
      return [key, { resolved, integrity: 'fixture' }];
    }),
  );
  for (const file of ['package-lock.json', 'node_modules/.package-lock.json']) {
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ packages }));
  }
  // A dependency's private copy is outside the worker's search path.
  fs.mkdirSync(path.join(dir, 'packages/apack-testing/dist/package/dist/node_modules/other/node_modules/elmdb'), { recursive: true });
  expect(installedReleases(dir)).toEqual(dependencies);
  const from = path.join(dir, importer);
  const nested = path.join(path.dirname(from), 'node_modules', name);
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(nested, 'package.json'), JSON.stringify({ name, main: 'index.js' }));
  const entry = path.join(nested, 'index.js');
  fs.writeFileSync(entry, '');
  expect(createRequire(from).resolve(name)).toBe(fs.realpathSync(entry));
  expect(() => installedReleases(dir)).toThrow(name);
});

it('rejects invalid CLI inputs before running Vitest or creating the output', async ({ onTestFinished }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-reports-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const against = path.join(dir, 'before.json');
  const out = path.join(dir, 'after.json');
  const run = (file: string) => measureStorage(['--against', file, '--out', out]);
  const cli = path.resolve(import.meta.dirname, '../../../scripts/measure-storage.ts');
  await expect(
    execFileWhileWorking(process.execPath, [cli, '--out', out], {
      env: { ...process.env, NAPI_RS_NATIVE_LIBRARY_PATH: path.join(dir, 'custom.node') },
    }),
  ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('Unset the native library override') });
  await expect(execFileWhileWorking(process.execPath, [cli, '--against=', '--out', out])).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining('--against requires a path'),
  });
  await expect(measureStorage(['--out', '  '])).rejects.toThrow('--out requires a path');
  const report = fixture();
  for (const [change, reason] of [
    [{ version: 1 }, 'versions differ'],
    [{ version: 2 }, 'versions differ'],
    [{ instrument: 'unsupported' }, 'instruments differ'],
    [{ revision: '' }, 'revision'],
    [{ dirty: undefined }, 'metadata'],
    [{ arch: null }, 'arch'],
    [{ readResponseBytes: {} }, 'readResponseBytes'],
    [{ dependencies: {} }, 'binding'],
  ] as const) {
    fs.writeFileSync(against, JSON.stringify({ ...report, ...change }));
    await expect(run(against)).rejects.toThrow(reason);
  }
  delete report.work['chat.open'].deliveries;
  fs.writeFileSync(against, JSON.stringify(report));
  await expect(run(against)).rejects.toThrow('chat.open.deliveries');
  expect(fs.existsSync(out)).toBe(false);
});
