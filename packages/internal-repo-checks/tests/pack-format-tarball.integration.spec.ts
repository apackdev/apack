// What `npm run pack-format:tarball` packs works in a project that has none of our packages: it compiles against the types,
// with neither Node's nor a browser's beside them, and reads the release that comes in the file.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tar from 'tar';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';

/** Reads the example as a program does that has only the package's name, and says what it read */
const READER = `
import * as fs from 'node:fs';
import { parseRelease, RELEASE_ENDINGS } from '@apackdev/pack-format';

const example = new URL('example/', import.meta.resolve('@apackdev/pack-format/package.json'));
const read = (file) => new Uint8Array(fs.readFileSync(new URL(file, example)));
const name = fs.readdirSync(example).find((file) => file.endsWith(RELEASE_ENDINGS.archive));
const release = await parseRelease(
  { name, archive: read(name), checksum: read(name + '.sha256'), integrity: read(name + '.integrity.json') },
  { unpacked: 1024 ** 2, described: 1024 ** 2 },
);
console.log(JSON.stringify(release));
`;
const TYPED = `
import { isHostCompatible, type PackManifest, type PackRelease } from '@apackdev/pack-format';

export const about = ({ features }: PackManifest): readonly string[] => Object.values(features).map(({ description }) => description);
export const fits = ({ manifest }: PackRelease): boolean => isHostCompatible(manifest.hostVersion, '0.4.0');
// @ts-expect-error -- A type that was left out is \`any\`, and takes every name
export const wrong = ({ integrity }: PackRelease) => integrity.provenance?.comit;
// @ts-expect-error -- The manifest's types come from the SDK, which isn't here
export const wrongToo = ({ scripts = [] }: PackManifest) => scripts.map(({ lable }) => lable);
`;
const TSCONFIG = {
  compilerOptions: { strict: true, noEmit: true, target: 'es2022', lib: ['es2022'], module: 'nodenext', types: [] },
  files: ['typed.ts'],
};

let project: string;
let packed: readonly string[];
const inPackage = (file: string) => path.join(project, 'node_modules/@apackdev/pack-format', file);

const packInto = async (folder: string): Promise<string> => {
  const script = ['scripts/with-source.mjs', 'node', 'scripts/pack-format-tarball.ts'];
  await execFileWhileWorking(process.execPath, [...script, folder], { cwd: REPO_ROOT });
  const [file, ...others] = fs.readdirSync(folder);
  expect(others).toEqual([]);
  return path.join(folder, file!);
};

beforeAll(async () => {
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pack-reader-')));
  packed = await Promise.all(['once', 'again'].map((name) => packInto(path.join(project, name))));
  fs.mkdirSync(inPackage('.'), { recursive: true });
  await tar.extract({ file: packed[0]!, cwd: inPackage('.'), strip: 1 });
  // What an install puts beside it
  const { dependencies } = JSON.parse(fs.readFileSync(inPackage('package.json'), 'utf8')) as { dependencies: Record<string, string> };
  for (const name of Object.keys(dependencies)) {
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules', name), path.join(project, 'node_modules', name), 'junction');
  }
  const files = {
    'package.json': '{ "type": "module" }',
    'reader.js': READER,
    'typed.ts': TYPED,
    'tsconfig.json': JSON.stringify(TSCONFIG),
  };
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(project, file), text);
});
afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

it('is the same file each time it is packed, with the reader, its types and an example in it', () => {
  const [once, again] = packed.map((file) => fs.readFileSync(file));
  expect(path.basename(packed[0]!)).toMatch(/^apackdev-pack-format-\d+\.\d+\.\d+\.tgz$/);
  expect(once!.equals(again!)).toBe(true);
  const files = fs.readdirSync(inPackage('.'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const names = files.map((entry) => path.relative(inPackage('.'), path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  const example = 'example/e2e-fixture-0.1.0.tgz';
  expect(names.sort()).toEqual([
    'LICENSE',
    'README.md',
    'dist/index.d.ts',
    'dist/index.js',
    example,
    `${example}.integrity.json`,
    `${example}.sha256`,
    'package.json',
  ]);
});

it('compiles against its types alone', async () => {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  await execFileWhileWorking(process.execPath, [tsc, '-p', project]);
});

it('reads the example, which says all that a release can', async () => {
  // Without what has this suite resolve our packages to their source
  const env = { ...process.env, NODE_OPTIONS: '' };
  const { stdout } = await execFileWhileWorking(process.execPath, ['reader.js'], { cwd: project, env });
  const { manifest, integrity, content, snapshot } = JSON.parse(stdout);
  expect(manifest).toMatchObject({
    id: 'e2e-fixture',
    description: expect.any(String),
    license: 'MIT',
    features: { memos: { surface: { label: 'Memos' }, steps: { stamp: expect.anything() } } },
    scripts: [expect.objectContaining({ id: 'add-memo' })],
    flows: [expect.objectContaining({ id: 'stamp' })],
  });
  expect(integrity.provenance).toEqual({
    repo: 'https://github.com/acme/e2e-fixture.git',
    commit: expect.stringMatching(/^[0-9a-f]{40}$/),
  });
  expect(content.entries.length).toBeGreaterThan(0);
  expect(snapshot.help.length).toBeGreaterThan(0);
});
