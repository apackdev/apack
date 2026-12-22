import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { startVitest } from 'vitest/node';
import type { Reporter } from 'vitest/reporters';
import { STORAGE_WORK_VERSION, storageDifferences, storageWork, type StorageWork } from './lib/storage-work.ts';

const root = path.resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: { out: { type: 'string' }, against: { type: 'string' } } });
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
const dirty = !!git('status', '--porcelain');
const at = new Date().toISOString();
const out = path.resolve(values.out ?? path.join(root, '.apack', 'storage', at.replaceAll(':', '-') + '.json'));
const previous = values.against ? JSON.parse(readFileSync(values.against, 'utf8')) : undefined;

// Record the install, which may differ from the checkout's requested pins.
const installed = JSON.parse(readFileSync(path.join(root, 'node_modules/.package-lock.json'), 'utf8')).packages;
if (process.env.NAPI_RS_NATIVE_LIBRARY_PATH) throw new Error('Unset the native library override for a comparable run.');
const bindings = Object.keys(installed).filter(key => key.startsWith('node_modules/@elmdb/binding-'))
  .map(key => key.slice('node_modules/'.length));
if (!bindings.length) throw new Error('No installed elmdb platform binding. Run npm ci first.');
const dependencies = Object.fromEntries(['elmdb', '@elmdb/ears', '@apackdev/state', ...bindings].map(name => {
  const entry = installed[`node_modules/${name}`];
  if (entry?.link || !entry?.resolved?.startsWith('https://')) {
    throw new Error(`Cannot identify released ${name}. Use the pinned install from npm ci.`);
  }
  return [name, entry.resolved];
}));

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

const specs = ['threads/be/query-work', 'threads/be/storage-chat', 'threads/be/storage-tools', 'brain/be/storage-history'];
const run = await startVitest('test', specs.map(spec => `tests/features/${spec}.spec.ts`), {
  root: path.join(root, 'packages/default-setup'), watch: false, maxWorkers: 1, silent: 'passed-only', reporters: ['default', reporter],
});
await run.close();
if (!process.exitCode) {
  const work = storageWork(samples);
  const changes = previous === undefined ? undefined : storageDifferences(previous, work);
  const result = { version: STORAGE_WORK_VERSION, at, revision, dirty, dependencies,
    node: process.version, platform: process.platform, arch: process.arch, work };
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(`Recorded ${Object.keys(work).length} storage workloads in ${out}`);
  if (changes) console.log(changes.join('\n') || 'All storage counts match.');
}
