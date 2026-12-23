// `apack pack export`: the archive it makes of a finished build, and the builds it makes none of. `dist` is sealed by hand
// here; an archive of a real build is `scaffold.integration.spec.ts`'s and `default-pack/archive.integration.spec.ts`'s.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { extractPackArchive, verifyPack } from '@apackdev/host/packs';
import { buildPackArchive } from '../../src/commands/archive.ts';
import { sealedPack } from '../_support/sealed-pack.ts';

let parent: string;
let root: string;
let out: string;

beforeEach(() => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-export-')));
  root = path.join(parent, 'pack');
  out = path.join(parent, 'release');
});
afterEach(() => fs.rmSync(parent, { recursive: true, force: true }));

it('makes one file an app verifies, with its checksum beside it', async () => {
  sealedPack(root, { files: { 'src/source.ts': 'first' }, runtime: 'module.exports = {};' });
  const { file, checksumFile, sha256 } = await buildPackArchive(root, out);
  expect(fs.readdirSync(out).sort()).toEqual(['sealed-pack-1.0.0.tgz', 'sealed-pack-1.0.0.tgz.sha256']);
  expect(fs.readFileSync(checksumFile, 'utf8')).toContain(sha256);

  const extracted = await extractPackArchive(file, path.join(parent, 'extracted'), sha256);
  expect(verifyPack(extracted).id).toBe('sealed-pack');
  expect(fs.readFileSync(path.join(extracted, 'runtime/index.cjs'), 'utf8')).toBe('module.exports = {};');
});

it.each([
  {
    build: 'its sources moved on from',
    options: [],
    edited: 'second',
    refusal: /is out of date: its sources or its installed packages changed/,
  },
  { build: 'that leaves parts out', options: ['--dev'], edited: 'first', refusal: /is a development build, which leaves parts out/ },
])('makes none of a build $build, and says what to run', async ({ options, edited, refusal }) => {
  sealedPack(root, { files: { 'src/source.ts': 'first' }, options });
  fs.writeFileSync(path.join(root, 'src/source.ts'), edited);
  const refused = buildPackArchive(root, out);
  await expect(refused).rejects.toThrow(refusal);
  await expect(refused).rejects.toThrow('Run "apack pack build"');
  expect(fs.existsSync(out)).toBe(false);
});
