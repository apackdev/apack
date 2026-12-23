// What gets published in a package's declarations: which sources have one, the relative specifiers rewritten to `.js`,
// which of them a consumer can reach, and the packages those pull in, which the manifest has to declare.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BareImports,
  emitDeclarations,
  reachableDeclarations,
  rewriteDeclarationExtensions,
} from '../../../scripts/lib/published-imports.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'published-declarations-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function rewrite(contents: string): string {
  fs.writeFileSync(path.join(dir, 'index.d.ts'), contents);
  rewriteDeclarationExtensions(dir);
  return fs.readFileSync(path.join(dir, 'index.d.ts'), 'utf-8');
}

describe('emitDeclarations', () => {
  const write = (name: string, contents: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, 'src', name)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', name), contents);
  };
  const emit = (folder: string) => {
    const options = '--declaration --emitDeclarationOnly --module esnext --moduleResolution bundler --allowImportingTsExtensions --strict';
    const libraries = '--target es2024 --lib es2024 --types node';
    emitDeclarations(
      [path.join(dir, 'src', folder)],
      [
        path.join(dir, 'src', folder, 'index.ts'),
        '--rootDir',
        path.join(dir, 'src'),
        '--outDir',
        path.join(dir, 'out'),
        ...`${options} ${libraries}`.split(' '),
      ],
    );
    return fs.readdirSync(path.join(dir, 'out'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
  };
  beforeEach(() => {
    // What `made` answers has a type that no other file can name, which TypeScript refuses to declare
    write('engine/registry.ts', 'interface Entry {\n  size: number;\n}\nexport const registry = (): Entry => ({ size: 1 });\n');
    write('engine/index.ts', "import { registry } from './registry.ts';\nexport function made() {\n  return registry();\n}\n");
    write('kit/index.ts', "import { made } from '../engine/index.ts';\nexport const size = (): number => made().size;\n");
  });

  it('writes those of the folder that is published, and asks nothing of what is bundled with it', () => {
    expect(emit('kit')).toEqual([path.join('kit', 'index.d.ts')]);
  });

  it('refuses a published source whose types no other file can name, and one that has a mistake', () => {
    expect(() => emit('engine')).toThrow("has or is using name 'Entry' from external module");
    write('kit/index.ts', 'export const size: string = 1;\n');
    expect(() => emit('kit')).toThrow("Type 'number' is not assignable to type 'string'");
  });
});

describe('rewriteDeclarationExtensions', () => {
  it('rewrites the import forms declarations actually use', () => {
    const after = rewrite(
      [
        "import './side.ts';",
        "import type { A } from './a.ts';",
        "export { B } from './b.ts';",
        "export * from './c.ts';",
        "declare module './aug.ts' { }",
        "import eq = require('./eq.ts');",
        "type D = import('./dyn.ts').D;",
        'export {};',
      ].join('\n'),
    );
    expect(after).not.toMatch(/\.ts'/);
    for (const name of ['side', 'a', 'b', 'c', 'aug', 'eq', 'dyn']) {
      expect(after).toContain(`'./${name}.js'`);
    }
  });

  // A regex over the text reads this as an import. The scanner knows it is a comment.
  it('leaves a specifier inside a doc comment alone', () => {
    const after = rewrite("/** @example import './doc.ts'; */\nexport {};\n");
    expect(after).toContain("import './doc.ts';");
  });

  // `.vue` resolves to the `button.d.vue.ts` beside it, and a bare package specifier is not ours to move
  it('touches neither .vue specifiers nor package specifiers', () => {
    const source = "import Button from './button.vue';\nimport type { X } from 'some-pkg/sub.ts';\nexport {};\n";
    expect(rewrite(source)).toBe(source);
  });

  it('rewrites every specifier on one line, whatever order the scanner reports them in', () => {
    const after = rewrite("export { a } from './aaa.ts';\nexport { b } from './b.ts';\nimport './ccccc.ts';\nexport {};\n");
    expect(after).toContain("'./aaa.js'");
    expect(after).toContain("'./b.js'");
    expect(after).toContain("'./ccccc.js'");
  });
});

describe('reachableDeclarations', () => {
  const declare = (name: string, contents: string) => fs.writeFileSync(path.join(dir, name), contents);
  const reached = () => reachableDeclarations(dir, { '.': { types: './index.d.ts' } }).map((file) => path.basename(file));

  it('follows what an entry imports as far as it goes, and leaves out what nothing imports', () => {
    declare('index.d.ts', "export * from './near.js';\n");
    declare('near.d.ts', "import type { Far } from './far.js';\nexport type Near = Far;\n");
    declare('far.d.ts', "export * from './index.js';\nexport type Far = 1;\n");
    declare('apart.d.ts', "import type { Hidden } from 'some-pkg';\nexport type Apart = Hidden;\n");
    expect(reached().sort()).toEqual(['far.d.ts', 'index.d.ts', 'near.d.ts']);
  });

  it('refuses an import of a declaration that is not there, and an entry that is not', () => {
    declare('index.d.ts', "export * from './gone.ts';\n");
    expect(reached).toThrow('index.d.ts names gone.ts, a declaration that was not built');
    fs.rmSync(path.join(dir, 'index.d.ts'));
    expect(reached).toThrow('the exports map names index.d.ts, a declaration that was not built');
  });
});

describe('BareImports.fromDeclaration', () => {
  const namesOf = (contents: string) => {
    const imports = new BareImports(dir);
    imports.fromDeclaration(contents, path.join(dir, 'index.d.ts'));
    return [...(imports as unknown as { imports: Map<string, Set<string>> }).imports.keys()].sort();
  };

  // `/// <reference types="x" />` pulls in x's declarations as surely as an import does
  it('counts a type reference directive as a dependency', () => {
    expect(namesOf('/// <reference types="some-pkg" />\nexport {};\n')).toEqual(['some-pkg']);
  });

  it('does not count a lib reference, which names no package', () => {
    expect(namesOf('/// <reference lib="dom" />\nexport {};\n')).toEqual([]);
  });

  it('skips relative and subpath-imports specifiers', () => {
    expect(namesOf("import './a.ts';\nimport '#internal';\nimport 'pkg';\nexport {};\n")).toEqual(['pkg']);
  });
});
