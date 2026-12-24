import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { readPackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { definePackTestConfig } from '../../src/testing/vitest.ts';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

it("keeps the runner's cache out of what the pack was built from", async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-runner-cache-')));
  directories.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"cache-fixture"}');
  fs.writeFileSync(path.join(root, 'source.ts'), 'export {};');
  const before = readPackBuildInputs(root);
  const config = await definePackTestConfig({ dataDirPrefix: `apack-cache-config-${process.pid}-` });
  const dataDir = config.test?.env?.APACK_USER_DATA_DIR;
  if (typeof dataDir === 'string') directories.push(dataDir);
  // Vitest keeps its results in a folder of its own below Vite's cache folder
  const cache = path.resolve(root, config.cacheDir ?? 'node_modules/.vite', 'vitest');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'results.json'), '{}');
  expect(readPackBuildInputs(root)).toEqual(before);
});
