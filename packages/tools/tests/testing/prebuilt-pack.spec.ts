import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { PACK_LAYOUT, PACK_SNAPSHOT_FORMAT } from '@apackdev/host/pack-format';
import { readPackBuild, sealPackBuild } from '@apackdev/host/packs';
import { packBuildInputsHash, readPackBuildInputs, writePackReceipt } from '@apackdev/host/build/pack-receipt';
import { assertPrebuiltPackCurrent } from '../../src/testing/prebuilt-pack.ts';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

/** A pack whose `dist` is a sealed build of its sources, made with `options` */
function builtPack(options: string[] = []) {
  const root = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-prebuilt-test-'))), 'pack');
  roots.push(path.dirname(root));
  const manifest = { id: 'prebuilt-test', name: 'Prebuilt test', version: '1.0.0', features: {} };
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  write('src/source.ts', 'FIRST');
  write(`dist/${PACK_LAYOUT.runtimeEntry}`, 'throw new Error("Checking a build must not run it");');
  write(`dist/${PACK_LAYOUT.snapshot}`, JSON.stringify({ format: PACK_SNAPSHOT_FORMAT }));
  const dist = path.join(root, 'dist');
  sealPackBuild(dist, manifest);
  writePackReceipt(dist, { inputs: packBuildInputsHash(readPackBuildInputs(root)), options, revision: readPackBuild(dist).revision });
  return { root, dist, source: path.join(root, 'src/source.ts') };
}

it('takes a build of the sources as they are, and refuses it once one moved, whatever its time says', () => {
  const { root, source } = builtPack();
  const { atime, mtime } = fs.statSync(source);
  fs.utimesSync(source, new Date(), new Date());
  expect(() => assertPrebuiltPackCurrent(root, false)).not.toThrow();

  fs.writeFileSync(source, 'OTHER');
  fs.utimesSync(source, atime, mtime);
  expect(() => assertPrebuiltPackCurrent(root, false)).toThrow(/out of date.*Run "apack pack build"/s);

  fs.writeFileSync(source, 'FIRST');
  expect(() => assertPrebuiltPackCurrent(root, false)).not.toThrow();
});

it('refuses output that changed, output that is gone, and a pack that was never built', () => {
  const { root, dist } = builtPack();
  const runtime = path.join(dist, PACK_LAYOUT.runtimeEntry);
  const built = fs.readFileSync(runtime);
  fs.appendFileSync(runtime, 'altered');
  expect(() => assertPrebuiltPackCurrent(root, false)).toThrow(/out of date.*Run "apack pack build"/s);
  fs.rmSync(runtime);
  expect(() => assertPrebuiltPackCurrent(root, false)).toThrow(/out of date.*Run "apack pack build"/s);
  fs.writeFileSync(runtime, built);
  expect(() => assertPrebuiltPackCurrent(root, false)).not.toThrow();

  fs.rmSync(dist, { recursive: true });
  expect(() => assertPrebuiltPackCurrent(root, false)).toThrow(/it has no dist/);
});

it('asks for the build that ships only when told to, and never takes a development build', () => {
  const complete = builtPack();
  expect(() => assertPrebuiltPackCurrent(complete.root, true)).toThrow(/Run "apack pack build --release"/);
  const release = builtPack(['--release']);
  expect(() => assertPrebuiltPackCurrent(release.root, true)).not.toThrow();
  expect(() => assertPrebuiltPackCurrent(release.root, false)).not.toThrow();
  expect(() => assertPrebuiltPackCurrent(builtPack(['--dev']).root, false)).toThrow(/development build.*Run "apack pack build"/);
});
