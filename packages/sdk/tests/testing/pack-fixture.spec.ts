import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../../package.json' with { type: 'json' };
import * as testing from '../../src/testing/index.ts';
import { packFixture } from '../../src/testing/pack-fixture.ts';

describe('packFixture', () => {
  it('writes the files of a case over its own, which is how a case adds the module it is about', () => {
    const dir = packFixture({ files: { 'src/f.ts': 'export const offence = 1;\n', 'pack.ts': '// the case\n' } });
    expect(fs.readFileSync(path.join(dir, 'src/f.ts'), 'utf-8')).toBe('export const offence = 1;\n');
    expect(fs.readFileSync(path.join(dir, 'pack.ts'), 'utf-8')).toBe('// the case\n');
    expect(fs.existsSync(path.join(dir, 'src/features/memos/page.vue'))).toBe(true);
  });

  /** What makes `@apackdev/*` resolve from inside the fixture, which every spec that builds one needs */
  it('links node_modules where it is asked to, and nowhere else', () => {
    const modules = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-fixture-modules-'));
    expect(fs.realpathSync(path.join(packFixture({ nodeModules: modules }), 'node_modules'))).toBe(fs.realpathSync(modules));
    expect(fs.existsSync(path.join(packFixture(), 'node_modules'))).toBe(false);
  });

  /** A `types` or `default` branch on its entry would open it to every pack, and so would exporting it from `./testing` */
  it('is out of reach of a pack: only the source condition has it, and ./testing does not', () => {
    // Read off the typed manifest, so removing the entry fails to compile rather than passing vacuously
    expect(Object.keys(manifest.exports['./testing/pack-fixture'])).toEqual(['@apackdev/source']);
    expect(Object.keys(testing)).not.toContain('packFixture');
  });
});
