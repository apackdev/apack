import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ownModuleFindings } from '../../src/build/own-module-specifiers.ts';

let packDir: string;

beforeEach(() => {
  packDir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-module-specifiers-'));
});
afterEach(() => {
  fs.rmSync(packDir, { recursive: true, force: true });
});

const write = (rel: string, contents = 'export const x = 1') => {
  const full = path.join(packDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, contents);
  return full;
};
const pack = (imports: unknown = { '#generated/*': './src/__generated__/*' }) =>
  write('package.json', JSON.stringify({ name: 'p', type: 'module', imports }));

/** What a specifier of `file` should say, if it names no file */
const named = (specifier: string, file = 'src/f.ts') => ownModuleFindings(packDir, [{ file, specifier }]).map((found) => found.named);

/** The two ways a pack names its own modules, which every case is asked in */
const FORMS = [
  { form: 'a # subpath import', of: (name: string) => `#generated/${name}` },
  { form: 'a relative path', of: (name: string) => `./__generated__/${name}` },
] as const;

describe.each(FORMS)('$form', ({ of }) => {
  it('names the file an extensionless specifier should have named', () => {
    pack();
    write('src/__generated__/events.ts');
    expect(named(of('events'))).toEqual([of('events.ts')]);
  });

  it('names the source behind an emitted extension, which a pack never produces', () => {
    pack();
    write('src/__generated__/events.ts');
    expect(named(of('events.js'))).toEqual([of('events.ts')]);
  });

  it('says nothing about a specifier that names its file', () => {
    pack();
    write('src/__generated__/events.ts');
    expect(named(of('events.ts'))).toEqual([]);
  });

  it('names a directory by its index file', () => {
    pack();
    write('src/__generated__/repository/index.ts');
    expect(named(of('repository'))).toEqual([of('repository/index.ts')]);
  });

  it('names a component, which no tool looks for by itself', () => {
    pack();
    write('src/__generated__/view.vue', '<template><div /></template>');
    expect(named(of('view'))).toEqual([of('view.vue')]);
  });

  it.each(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'])('names a %s file, and an index of one', (ext) => {
    pack();
    write(`src/__generated__/a${ext}`);
    write(`src/__generated__/d/index${ext}`);
    expect([...named(of('a')), ...named(of('d'))]).toEqual([of(`a${ext}`), of(`d/index${ext}`)]);
  });

  it('leaves alone a .js specifier that does name a .js file', () => {
    pack();
    write('src/__generated__/flow-helpers.js');
    expect(named(of('flow-helpers.js'))).toEqual([]);
  });

  it('leaves alone a name pointing at no file, which the bundler reports with more context', () => {
    pack();
    expect(named(of('nothing-here'))).toEqual([]);
  });
});

describe('ownModuleFindings', () => {
  it('answers each finding with what its caller knows of it, a relative one from the file that wrote it', () => {
    pack();
    write('src/__generated__/ears.ts');
    write('src/features/a/fe/panel.vue', '<template><div /></template>');
    expect(
      ownModuleFindings(packDir, [
        { file: 'src/f.ts', line: 3, specifier: '#generated/ears' },
        { file: 'src/f.ts', line: 4, specifier: '#generated/ears.ts' },
        { file: 'src/features/a/fe/view.vue', line: 12, specifier: './panel' },
        { file: 'src/features/a/fe/view.vue', line: 13, specifier: '../../../f' },
      ]),
    ).toEqual([
      { file: 'src/f.ts', line: 3, specifier: '#generated/ears', named: '#generated/ears.ts' },
      { file: 'src/features/a/fe/view.vue', line: 12, specifier: './panel', named: './panel.vue' },
    ]);
  });

  /** A caller hands over all that a source names: which are the pack's own is this rule's to know */
  it.each(['@apackdev/sdk', 'vue', 'node:fs', '#3B82F6', '#generated/nothing-here', './f.ts/below-a-file'])(
    'is silent about %s',
    (specifier) => {
      pack();
      write('src/f.ts');
      expect(named(specifier)).toEqual([]);
    },
  );

  it('checks a relative specifier in a pack that declares no subpath imports at all', () => {
    write('package.json', JSON.stringify({ name: 'p', type: 'module' }));
    write('src/sibling.ts');
    expect(named('#generated/events')).toEqual([]);
    expect(named('./sibling')).toEqual(['./sibling.ts']);
  });

  it('leaves alone a specifier an exact pattern maps, whose target carries the extension', () => {
    pack({ '#app': './src/app.ts', '#generated/*': './src/__generated__/*' });
    write('src/app.ts');
    expect(named('#app')).toEqual([]);
  });

  it('follows the longest pattern that matches, as Node does, whatever order they are declared in', () => {
    pack({ '#gen/*': './src/a/*', '#gen/deep/*': './src/b/*' });
    write('src/a/deep/thing.js');
    write('src/b/thing.ts');
    write('src/a/other.tsx');
    expect([...named('#gen/deep/thing'), ...named('#gen/other')]).toEqual(['#gen/deep/thing.ts', '#gen/other.tsx']);
  });
});
