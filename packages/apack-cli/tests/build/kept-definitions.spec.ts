// When a development build keeps the script editors' definitions, and when it has them made anew. A stand-in makes them
// here, of two files; what TypeScript reads for real ones is `dsl-defs.integration.spec.ts`'s, and a build that keeps them
// `pack-build.integration.spec.ts`'s.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PackManifest } from '@apackdev/pack-format';
import { readPackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { bundleDslDefs, type DslDefinitions } from '../../src/build/dsl-defs.ts';
import { keptDslDefs } from '../../src/build/kept-definitions.ts';
import { sdkVersion } from '../../src/utils.ts';

vi.mock('../../src/build/dsl-defs.ts', () => ({ bundleDslDefs: vi.fn() }));
vi.mock('../../src/utils.ts', { spy: true });

const READ = ['src/rows.ts', 'src/__generated__/events.ts'];
const makeDefinitions = (dir: string): Promise<DslDefinitions> => {
  const read = READ.map((file) => path.join(dir, file));
  return Promise.resolve({ definitions: { rows: read.map((file) => fs.readFileSync(file, 'utf8')).join('') }, read });
};

let parent: string;
let root: string;

beforeEach(() => {
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-kept-')));
  root = packFixture({
    at: path.join(parent, 'pack'),
    files: {
      'src/rows.ts': 'the rows',
      'src/Page.vue': 'the page',
      'src/tsconfig.json': '{}',
      'yarn.lock': 'the packages',
      'node_modules/.package-lock.json': '{}',
    },
  });
  vi.mocked(bundleDslDefs).mockReset().mockImplementation(makeDefinitions);
  vi.mocked(sdkVersion).mockReset();
});
afterEach(() => {
  fs.rmSync(parent, { recursive: true, force: true });
});

const write = (file: string, text: string, dir = root) => fs.writeFileSync(path.join(dir, file), text);
const manifest = (entry = 'src/rows.ts') => ({ extensions: { dsl: { rows: { entry } } } }) as unknown as PackManifest;
const defs = (dir = root, declared = manifest()) => keptDslDefs(dir, declared, readPackBuildInputs(dir));
const timesMade = () => vi.mocked(bundleDslDefs).mock.calls.length;

it.each([
  ['a page', 'src/Page.vue'],
  ['a module they are not made from', 'src/sibling.ts'],
])('are kept after an edit of %s, and still say what they were made from', async (_, file) => {
  const made = await defs();
  write(file, 'edited');
  expect(await defs()).toEqual({ ...made, kept: true });
  expect(timesMade()).toBe(1);
});

it.each([
  ['a file they were made from is edited', () => write('src/rows.ts', 'edited')],
  ['a generated one is another', () => write('src/__generated__/events.ts', 'edited')],
  ['a generated one is gone', () => fs.rmSync(path.join(root, 'src/__generated__/events.ts'))],
  // Either can change which file a module's name means
  ['there is a new file', () => write('src/other.ts', 'new')],
  ['a file is gone', () => fs.rmSync(path.join(root, 'src/sibling.ts'))],
  ['there is a new generated file', () => write('src/__generated__/other.ts', 'new')],
  ['its package.json says something else', () => write('package.json', '{}')],
  ['a tsconfig further in does', () => write('src/tsconfig.json', '{ "compilerOptions": {} }')],
  ['its lockfile does', () => write('yarn.lock', 'other packages')],
  ['npm installed something', () => write('node_modules/.package-lock.json', '{ "packages": {} }')],
  ['another version of the CLI makes them', () => vi.mocked(sdkVersion).mockReturnValue('another')],
])('are made anew when %s', async (_, change) => {
  await defs();
  vi.mocked(bundleDslDefs).mockImplementation(async () => ({ definitions: { rows: 'made anew' }, read: [] }));
  change();
  expect(await defs()).toEqual({ definitions: { rows: 'made anew' }, read: [] });
});

it('are made anew for other entries', async () => {
  await defs();
  await defs(root, manifest('src/other.ts'));
  expect(timesMade()).toBe(2);
});

it.each([
  ['cut short', (kept: string) => kept.slice(0, -10)],
  ['changed', (kept: string) => kept.replace('the rows', 'some rows')],
  ['something else', () => 'null'],
])('are made anew when what was kept is %s', async (_, damage) => {
  const made = await defs();
  const file = path.join(root, '.apack/definitions.json');
  fs.writeFileSync(file, damage(fs.readFileSync(file, 'utf8')));
  expect(await defs()).toEqual(made);
  expect(timesMade()).toBe(2);
  // And are whole again
  expect(await defs()).toEqual({ ...made, kept: true });
});

it('are not kept when a file was edited while they were made', async () => {
  vi.mocked(bundleDslDefs).mockImplementationOnce((dir) => {
    write('src/rows.ts', 'edited');
    return makeDefinitions(dir);
  });
  expect((await defs()).definitions.rows).toContain('edited');
  // Undone, so the inputs are the ones the first build began with
  write('src/rows.ts', 'the rows');
  expect((await defs()).definitions.rows).toContain('the rows');
});

it("are made of a copy's own files in a copy of the pack", async () => {
  await defs();
  const copy = path.join(parent, 'copy');
  fs.cpSync(root, copy, { recursive: true });
  expect((await defs(copy)).read).toEqual(READ.map((file) => path.join(copy, file)));
  write('src/rows.ts', 'edited', copy);
  expect((await defs(copy)).definitions.rows).toContain('edited');
});
