import { execFileSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { Reporter } from 'vitest/reporters';
import { verifyHoistedOverrides } from './lib/external-packages.mjs';
import {
  STORAGE_WORK_VERSION,
  STORAGE_INSTRUMENT,
  byteTable,
  readBudgets,
  storageDifferences,
  storageWork,
  validateReport,
  verifyReleases,
  type StorageReport,
  type StorageWork,
} from './lib/storage-work.ts';

const root = path.resolve(import.meta.dirname, '..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

/** Search only the trees the pack loads. A nested install can shadow a pin anywhere inside
 * a published dist (including a generated chunk), even with no entry in either lockfile. */
function workerSearchPaths(directory: string, names: string[]) {
  const modules = path.join(directory, 'node_modules');
  const paths = new Set<string>();
  for (const tree of [
    'scripts',
    'packages/default-setup/src',
    'packages/default-setup/tests',
    'packages/apack-sdk/dist',
    'packages/apack-testing/dist',
    ...names.map((name) => `node_modules/${name}`),
  ]) {
    const cwd = path.join(directory, tree);
    // Include intermediate workspace and scope directories up to the verified hoist.
    for (const dir of createRequire(path.join(cwd, 'index.js')).resolve.paths('elmdb') ?? []) {
      if (dir === modules) break;
      paths.add(dir);
    }
    for (const nested of globSync('**/node_modules', { cwd, exclude: ['**/node_modules/*'] })) {
      paths.add(path.join(cwd, nested));
    }
  }
  return paths;
}

/** Compare npm's actual installation with both the released assets and this checkout's lock. */
export function installedReleases(directory: string) {
  const installed = json(path.join(directory, 'node_modules/.package-lock.json')).packages;
  const locked = json(path.join(directory, 'package-lock.json')).packages;
  const bindings = Object.keys(installed)
    .filter((key) => key.startsWith('node_modules/@elmdb/binding-'))
    .map((key) => key.slice('node_modules/'.length));
  const dependencies: Record<string, string> = {};
  for (const name of ['elmdb', '@elmdb/ears', '@apackdev/state', ...bindings]) {
    const key = `node_modules/${name}`;
    const entry = installed[key];
    if (
      entry?.link
      || !entry?.resolved
      || entry.resolved !== locked[key]?.resolved
      || !entry.integrity
      || entry.integrity !== locked[key]?.integrity
      || json(path.join(directory, key, 'package.json')).name !== name
    ) {
      throw new Error(`Cannot identify released ${name}. Use the pinned install from npm ci.`);
    }
    dependencies[name] = entry.resolved;
  }
  verifyReleases({ dependencies, platform: process.platform, arch: process.arch });
  const problems = verifyHoistedOverrides(directory, dependencies);
  const names = Object.keys(dependencies);
  for (const dir of workerSearchPaths(directory, names)) {
    for (const name of names) {
      if (existsSync(path.join(dir, name))) problems.push(`${name} shadowed in ${dir}`);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return dependencies;
}

export async function measureStorage(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { out: { type: 'string' }, against: { type: 'string' } } });
  for (const [key, value] of Object.entries(values)) {
    if (!value.trim()) throw new Error(`--${key} requires a path`);
  }
  let previous: StorageReport | undefined;
  if (values.against !== undefined) {
    const input: unknown = json(values.against);
    validateReport(input);
    previous = input;
  }
  const at = new Date().toISOString();
  const out = path.resolve(values.out ?? path.join(root, '.apack', 'storage', at.replaceAll(':', '-') + '.json'));
  if (existsSync(out)) throw new Error(`Refusing to overwrite ${out}`);
  if (process.env.NAPI_RS_NATIVE_LIBRARY_PATH) throw new Error('Unset the native library override for a comparable run.');
  const dependencies = installedReleases(root);
  // Resolve from EARS' database entry and check which binding loaded. The native loader
  // prefers a local .node file over the platform package.
  const load = createRequire(import.meta.url);
  const database = createRequire(load.resolve('@elmdb/ears/database'));
  const binding = Object.keys(dependencies).find((name) => name.startsWith('@elmdb/binding-'))!;
  if (database('elmdb') !== load.cache[load.resolve(binding)]?.exports) {
    throw new Error(`elmdb did not load the installed ${binding}`);
  }
  const revision = git('rev-parse', 'HEAD');
  const dirty = !!git('status', '--porcelain');
  const { startVitest } = await import('vitest/node');
  const samples: StorageWork[] = [];
  const reporter: Reporter = {
    onTestRunEnd(modules, errors, reason) {
      if (reason !== 'passed' || errors.length) return;
      for (const module of modules) {
        for (const test of module.children.allTests()) {
          if (test.result().state !== 'passed') throw new Error(`Missing verdict for ${test.name}`);
          const { storageWork } = test.meta() as { storageWork?: StorageWork };
          if (storageWork) samples.push(storageWork);
        }
      }
    },
  };

  const specs = [
    'threads/be/query-work',
    'threads/be/storage-chat',
    'threads/be/storage-tools',
    'threads/be/storage-writer',
    'brain/be/storage-history',
  ];
  const run = await startVitest(
    'test',
    specs.map((spec) => `tests/features/${spec}.spec.ts`),
    {
      root: path.join(root, 'packages/default-setup'),
      watch: false,
      maxWorkers: 1,
      silent: 'passed-only',
      reporters: ['default', reporter],
    },
  );
  await run.close();
  if (process.exitCode) return;
  const result: StorageReport = {
    version: STORAGE_WORK_VERSION,
    instrument: STORAGE_INSTRUMENT,
    at,
    revision,
    dirty,
    dependencies,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    ...storageWork(samples),
  };
  if (previous) console.log(storageDifferences(previous, result).join('\n') || 'All exact storage counts and environment match.');
  console.log(byteTable(result, previous).join('\n'));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  const failures = readBudgets(result);
  if (failures.length) throw new Error([...failures, `Measurements saved in ${out}`].join('\n'));
  console.log(`Recorded ${Object.keys(result.work).length} storage workloads in ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await measureStorage(process.argv.slice(2));
}
