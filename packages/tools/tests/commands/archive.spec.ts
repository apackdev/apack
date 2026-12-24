// `apack pack export`: the archive it makes of a finished build, and the builds it makes none of. `dist` is sealed by hand
// here; an archive of a real build is `scaffold.integration.spec.ts`'s and `archive.shipped.spec.ts`'s.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { extractPackArchive, PACK_LAYOUT, verifyPack } from '@apackdev/host/packs';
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

it('makes one file an app verifies, with what a release attaches beside it', async () => {
  sealedPack(root, { files: { 'src/source.ts': 'first' }, built: { [PACK_LAYOUT.runtimeEntry]: 'module.exports = {};' } });
  const { file, checksumFile, integrityFile, sha256 } = await buildPackArchive(root, out);
  expect(fs.readdirSync(out).sort()).toEqual([file, checksumFile, integrityFile].map((made) => path.basename(made)).sort());
  expect(path.basename(file)).toBe('sealed-pack-1.0.0.tgz');
  expect(fs.readFileSync(checksumFile, 'utf8')).toContain(sha256);

  const extracted = await extractPackArchive(file, path.join(parent, 'extracted'), sha256);
  const integrity = verifyPack(extracted);
  expect(integrity.id).toBe('sealed-pack');
  expect(JSON.parse(fs.readFileSync(integrityFile, 'utf8'))).toEqual(integrity);
  expect(fs.readFileSync(path.join(extracted, PACK_LAYOUT.runtimeEntry), 'utf8')).toBe('module.exports = {};');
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
