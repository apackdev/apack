import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundleDslDefs, withoutRenameSuffixes } from '../../src/build/dsl-defs';
import type { PackManifest } from '@apackdev/pack-format';

/**
 * The DSL editors load the declarations `apack pack build` writes, with no node_modules behind them: a
 * package import left in a definitions file is a type the editor silently can't resolve.
 */
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsl-defs-'));
  // The pack resolves @apackdev/* as an installed pack does
  fs.mkdirSync(path.join(dir, 'node_modules', '@apackdev'), { recursive: true });
  fs.symlinkSync(path.resolve(__dirname, '..', '..', '..', 'apack-sdk'), path.join(dir, 'node_modules', '@apackdev', 'sdk'));
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'esnext',
        moduleResolution: 'bundler',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        customConditions: ['@apackdev/source'],
        allowImportingTsExtensions: true,
      },
      include: ['src/**/*.ts'],
    }),
  );
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), content);
}

function manifest(entry: Record<string, unknown>): PackManifest {
  return {
    id: 'defs-pack',
    name: 'Defs Pack',
    version: '1.0.0',
    extensions: { dsl: { console: { entry: 'src/defs/console.ts', ...entry } } },
  } as PackManifest;
}

const consoleDefs = async (entry: Record<string, unknown> = {}): Promise<string> =>
  (await bundleDslDefs(dir, manifest(entry))).definitions.console!;

describe('bundleDslDefs', () => {
  it("inlines the pack's own modules and the SDK, wraps them as the editor's module, and says what it read", async () => {
    write('src/local.ts', 'export interface Row { id: string }\n');
    write(
      'src/defs/console.ts',
      ["export type { Row } from '../local.ts';", "export type { ArtifactItem } from '@apackdev/sdk/artifacts';"].join('\n'),
    );

    const { definitions, read } = await bundleDslDefs(dir, manifest({}));
    expect(Object.keys(definitions)).toEqual(['console']);
    const defs = definitions.console!;
    expect(defs).toMatch(/^declare module "@app\/defs\/console" \{/);
    expect(defs.trimEnd()).toMatch(/\}$/);
    expect(defs).toMatch(/interface Row \{/);
    expect(defs).toMatch(/interface ArtifactItem</);
    expect(defs).not.toMatch(/from '@apackdev\//);
    const real = fs.realpathSync(dir);
    expect(read.map((file) => fs.realpathSync(file))).toEqual(
      expect.arrayContaining([path.join(real, 'src/defs/console.ts'), path.join(real, 'src/local.ts')]),
    );
  });

  it('says every file they were made from: one a type was only inferred from, and the declarations no module imports', async () => {
    const tsconfig = JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
    write('tsconfig.json', JSON.stringify({ ...tsconfig, include: ['src/**/*.ts', 'tests/**/*.ts'] }));
    write('src/values/version.ts', "export const version = () => 'one' as const;\n");
    write('src/rows/row.ts', "import { version } from '../values/version.ts';\nexport const row = { version: version() };\n");
    write('src/ambient/globals.d.ts', 'interface Everywhere { id: string }\n');
    // No part of what is built, so a build that said it was used would be refused
    write('tests/globals.d.ts', 'interface InTests { id: string }\n');
    write('src/defs/console.ts', "export { row } from '../rows/row.ts';\n");

    const { definitions, read } = await bundleDslDefs(dir, manifest({}));
    expect(definitions.console).toMatch(/version: "one"/);
    const own = read.map((file) => path.relative(dir, file).split(path.sep).join('/')).filter((file) => /^[^.]/.test(file));
    expect(own.filter((file) => !file.startsWith('node_modules/')).sort()).toEqual([
      'src/ambient/globals.d.ts',
      'src/defs/console.ts',
      'src/rows/row.ts',
      'src/values/version.ts',
      'tsconfig.json',
    ]);
  });

  it("inlines the engine's types, which the SDK passes on", async () => {
    write('src/defs/console.ts', "export { untypedQuery as query } from '@apackdev/sdk/ears';\n");
    const defs = await consoleDefs();
    expect(defs).toMatch(/interface QueryBuilder</);
    expect(defs).not.toMatch(/from '/);
  });

  it("takes any name for an icon's, rather than leave an import of the package that has them", async () => {
    write('src/defs/console.ts', "export type { IconName } from '@apackdev/sdk/define';\n");
    const defs = await consoleDefs();
    expect(defs).toMatch(/type IconName =/);
    expect(defs).not.toMatch(/from '/);
  });

  it('keeps the value of a name that is a type too, in a module that is read whole', async () => {
    write(
      'src/entities.ts',
      [
        'export const Note = { fields: { title: String } };',
        'export type Note = { title: string };',
        'export interface Only { id: string }',
      ].join('\n'),
    );
    write('src/defs/console.ts', "export type Entities = typeof import('../entities.ts');\n");
    const defs = await consoleDefs();
    const file = ts.createSourceFile('defs.d.ts', defs, ts.ScriptTarget.Latest, true);
    const exported: Record<string, boolean> = {};
    const visit = (node: ts.Node): void => {
      if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const { name } of node.exportClause.elements) exported[name.text] = node.isTypeOnly;
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    // Whether each is exported as a type alone
    expect(exported).toMatchObject({ Note: false });
    expect(defs).toMatch(/declare const \w+_Note: typeof Note;/);
  });

  it.each([
    ['its own folder', { paths: { '#own/*': ['./src/own/*'] } }],
    ['a folder its tsconfig sets', { baseUrl: './src', paths: { '#own/*': ['own/*'] } }],
  ])('inlines a module named by a # subpath, which the tsconfig maps from %s', async (_, mapping) => {
    const tsconfig = JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
    write('tsconfig.json', JSON.stringify({ ...tsconfig, compilerOptions: { ...tsconfig.compilerOptions, ...mapping } }));
    write('src/own/row.ts', 'export interface Row { id: string }\n');
    write('src/defs/console.ts', "export type { Row } from '#own/row';\n");
    const defs = await consoleDefs();
    expect(defs).toMatch(/interface Row \{/);
    expect(defs).not.toContain('#own');
  });

  it('leaves other packages imports until the entry inlines them', async () => {
    write('src/defs/console.ts', "export type { Nested } from 'nested-dep';\n");
    write('node_modules/nested-dep/package.json', JSON.stringify({ name: 'nested-dep', version: '1.0.0', types: 'index.d.ts' }));
    write('node_modules/nested-dep/index.d.ts', 'export interface Nested { deep: true }\n');

    expect(await consoleDefs()).toMatch(/from 'nested-dep'/);

    const inlined = await consoleDefs({ inline: ['nested-dep'] });
    expect(inlined).toMatch(/interface Nested \{/);
    expect(inlined).not.toMatch(/from 'nested-dep'/);
  });

  it('writes the same text from the same sources, whichever file is read sooner', async () => {
    write('src/keyed.ts', 'export declare function keyed<K extends string>(...names: K[]): { names: K; has: { [N in K]: boolean } };\n');
    write('src/defs/console.ts', "export * from '../a.ts';\nexport * from '../b.ts';\n");
    // Both name `second`, and TypeScript writes a type's members in the order in which it met their names
    const sources = { 'src/a.ts': "keyed('second')", 'src/b.ts': "keyed('first', 'second')" };
    const defsWithLong = (long: string) => {
      for (const [file, value] of Object.entries(sources)) {
        const comment = file === long ? `// ${'long '.repeat(1_000_000)}\n` : '';
        write(file, `${comment}import { keyed } from './keyed.ts';\nexport const ${path.basename(file, '.ts')} = ${value};\n`);
      }
      return consoleDefs();
    };

    const defs = await defsWithLong('src/a.ts');
    expect(defs).toMatch(/b: \{\s+names: "second" \| "first";\s+has: \{\s+second: boolean;\s+first: boolean;/);
    expect(await defsWithLong('src/b.ts')).toBe(defs);
  });

  it.each(['./gone.ts', '#own/gone', '@apackdev/sdk/gone'])('fails on an import of %s, naming the entry and the module', async (gone) => {
    write('src/defs/console.ts', `export type { Missing } from '${gone}';\n`);
    await expect(bundleDslDefs(dir, manifest({}))).rejects.toThrow(/^console: /);
    await expect(bundleDslDefs(dir, manifest({}))).rejects.toThrow(gone);
  });
});

describe('withoutRenameSuffixes', () => {
  it('drops a suffix rollup added for a name only a global takes', () => {
    expect(withoutRenameSuffixes('interface Node$1 { id: string }\ndeclare const root: Node$1;\nexport { Node$1 as Node };\n')).toBe(
      'interface Node { id: string }\ndeclare const root: Node;\nexport { Node as Node };\n',
    );
  });

  it('keeps the suffixes of a name two declarations share, so they stay apart', () => {
    const code = [
      "declare namespace EARS { const Entity: { readonly Relation: 'Relation' }; }",
      "declare namespace EARS$1 { const Entity: { readonly Flow: 'Flow' }; }",
      'declare const flow: typeof EARS$1.Entity.Flow;',
      'export { EARS$1 as EARS, flow };',
      '',
    ].join('\n');
    expect(withoutRenameSuffixes(code)).toBe(code);
  });
});
