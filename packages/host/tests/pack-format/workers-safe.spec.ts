// A registry of packs would run on a server that isn't Node, and would say of a pack what the app says of it.
import * as path from 'node:path';
import * as vm from 'node:vm';
import * as esbuild from 'esbuild';
import { expect, it } from 'vitest';

it('runs where there is no Node: neither what it is made of nor what it calls is one of its modules', async () => {
  const { outputFiles, metafile } = await esbuild.build({
    stdin: { contents: "export * from '../../src/pack-format/index.ts';", resolveDir: import.meta.dirname },
    // What the inputs are named from, wherever the spec is run
    absWorkingDir: path.resolve(import.meta.dirname, '../../..'),
    bundle: true,
    write: false,
    metafile: true,
    format: 'iife',
    globalName: 'PackFormat',
    // Refuses an import of a Node module, which this platform doesn't have
    platform: 'neutral',
    mainFields: ['module', 'main'],
    conditions: ['@apackdev/source', 'worker', 'browser'],
  });
  const inputs = Object.keys(metafile.inputs);
  expect(inputs).toContain('host/src/pack-format/read.ts');
  // It compiles a schema to a function, which such a server refuses
  expect(inputs.filter((input) => /node_modules\/ajv\//.test(input))).toEqual([]);

  const context = vm.createContext({ TextEncoder, TextDecoder, structuredClone, URL, AbortController, console });
  vm.runInContext(outputFiles[0]!.text, context);
  const { PackFormat } = context as { PackFormat: typeof import('../../src/pack-format/index.ts') };

  const manifest = PackFormat.parseManifest({ id: 'worker-pack', name: 'Worker', version: '1.0.0', hostVersion: '>=0.4.0', features: {} });
  expect(PackFormat.parseSnapshot({ format: PackFormat.PACK_SNAPSHOT_FORMAT }, manifest).format).toBe(PackFormat.PACK_SNAPSHOT_FORMAT);
  expect(PackFormat.isHostCompatible(manifest.hostVersion, '0.4.0')).toBe(true);
  expect(() => PackFormat.parseManifest({})).toThrow('apack.json id: ');
});
