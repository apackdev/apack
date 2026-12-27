// What the app's script editors complete against: for each language of the pack (`dsl`), the declarations its entry module
// exports, bundled into one text. The pack's snapshot carries them, so an editor reads them as data.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isBuiltin } from 'node:module';
import type { Plugin } from 'rollup';
import ts from 'typescript';
import type { LanguageSource } from '../pack-build/index.ts';
import { isPackInputPath } from '@apackdev/host/build/pack-inputs';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { readPackTsconfig, type PackTsconfig } from './pack-tsconfig.ts';

/** A package specifier (`vue`, `node:fs`), rather than a path or one of the pack's own `#` subpaths */
const isPackageSpecifier = (id: string): boolean => !/^[.#\0]/.test(id) && !path.isAbsolute(id);

/**
 * Rollup renames a symbol whose name is taken (`Foo$1`), often by a global the declarations shadow anyway; those
 * suffixes only confuse completions, so they're dropped. A name two bundled declarations share keeps its suffixes:
 * dropping them would merge the declarations (the SDK's namespace `EARS` with the value console code has), and the first one
 * would answer for both.
 */
export function withoutRenameSuffixes(code: string): string {
  const declared = new Set(
    [
      ...code.matchAll(
        /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:namespace|module|const|let|var|type|interface|function|class|enum)\s+([\w$]+)/gm,
      ),
    ].map((match) => match[1]),
  );
  return code.replace(/\b(\w+)\$\d+\b/g, (renamed, name: string) => (declared.has(name) ? renamed : name));
}

/**
 * A module that is read whole (`typeof import('./entities.ts')`) is bundled as a namespace, and rollup-plugin-dts keeps a
 * name in it that is a value and a type as the type alone. An entity is both: the value its rows are read from, and the
 * type of one. This gives such a name its value back.
 */
function withValuesOfTypes(code: string): string {
  const values = new Set(Array.from(code.matchAll(/^(?:export )?declare const ([\w$]+)/gm), ([, name]) => name));
  return code
    .replace(/^type ([\w$]+)(?:<.*>)? = ([\w$]+)(?:<.*>)?;$/gm, (alias, name: string, of: string) => {
      if (!name.endsWith(`_${of}`) || !values.has(of)) return alias;
      values.add(name);
      return `${alias}\ndeclare const ${name}: typeof ${of};`;
    })
    .replace(/^( +export) type (\{ (.*) \};)$/gm, (line, start: string, end: string, names: string) =>
      names.split(', ').some((name) => values.has(name.split(' as ')[0])) ? `${start} ${end}` : line,
    );
}

/**
 * An icon goes by a name that `lucide-vue-next` exports, one of some thousand. No script names one and no editor has the
 * package, so in a definitions text any name is an icon's.
 */
const withAnyIcon = (code: string): string =>
  code.replace(/^import \* as ([\w$]+) from 'lucide-vue-next';$/m, 'declare const $1: Record<string, unknown>;');

/**
 * What the pack's tsconfig says about resolving a module. Its `include` covers the whole pack, components and tests
 * included, which a definitions bundle neither needs nor can afford: these options let it follow the entry's imports
 * alone.
 */
function resolutionOptions(tsconfig?: PackTsconfig): ts.CompilerOptions {
  const { baseUrl, paths, pathsBasePath, module, moduleResolution, target, jsx } = tsconfig?.options ?? {};
  // The `@apackdev` packages' own declarations name .ts files
  return { baseUrl, paths, pathsBasePath, module, moduleResolution, target, jsx, allowImportingTsExtensions: true, skipLibCheck: true };
}

/**
 * Reads the modules' files one after another. TypeScript writes the members of an inferred type, and the parts of a union, in
 * the order in which it first met their names, in whichever module that was, so the same sources give the same text only
 * when their modules come in the same order. Rollup reads several files at a time and goes on with whichever is there first.
 */
const readInOrder: Plugin = {
  name: 'read-in-order',
  load: (id) => fs.readFileSync(id, 'utf8'),
};

/** One entry's declarations with the modules it imports inlined, but for those `isExternal` leaves as imports */
async function bundleDeclarations(
  input: string,
  isExternal: (id: string) => boolean,
  compilerOptions: ts.CompilerOptions,
): Promise<string> {
  const { rollup } = await import('rollup');
  const { dts } = await import('rollup-plugin-dts');
  await using bundle = await rollup({
    input,
    external: isExternal,
    plugins: [readInOrder, dts({ respectExternal: true, compilerOptions })],
    onwarn: ({ code, exporter, id }) => {
      // Rollup would leave it an import, and the editor would complete nothing from it and say nothing
      if (code === 'UNRESOLVED_IMPORT') throw new Error(`${path.basename(id!)} imports ${exporter}, which isn't there`);
      // The rest is of the declarations, not of the pack: an import only a type used, a cycle between two .d.ts files
    },
  });
  const { output } = await bundle.generate({ format: 'es' });
  return withAnyIcon(withValuesOfTypes(output[0].code));
}

/**
 * The files TypeScript reads for these entries, the tsconfig's own among them. Rollup's list has fewer: a module that a type
 * was only inferred from, or a declaration file that the tsconfig includes, is in it only when it lies in the folder of a
 * module that was bundled, or below that.
 */
function filesRead(packDir: string, entries: readonly string[], tsconfig?: PackTsconfig): string[] {
  // One in `tests/` is no part of what is built
  const ambient = (tsconfig?.declarations ?? []).filter((file) => isPackInputPath(path.relative(packDir, file)));
  // The bundler's programs resolve JSON whatever the tsconfig says
  const program = ts.createProgram([...entries, ...ambient], { ...tsconfig?.options, resolveJsonModule: true });
  return [...(tsconfig?.files ?? []), ...program.getSourceFiles().map(({ fileName }) => fileName)];
}

/** The packages every pack's definitions are written with: ours, and the engine, whose types `@apackdev/sdk/ears` passes on */
const INLINED = ['@apackdev', '@elmdb/ears'];

/** What the script editors of a pack complete against */
export interface DslDefinitions {
  /** Each DSL type's text, by its name */
  readonly definitions: Record<string, string>;
  /** Every file they were made from */
  readonly read: readonly string[];
}

/**
 * The definitions of each DSL type an editor edits, by name, each wrapped as the `@app/defs/<name>` module that editor
 * compiles its code against. With them, the files they were made from.
 *
 * Monaco has no node_modules, so a declaration it can't resolve is a silently missing completion: the
 * pack's own modules and `INLINED` are inlined, and `inline` adds further packages (the AI SDK's, for
 * `services.inference`). Everything else stays an import.
 */
export async function bundleDslDefs(packDir: string, languages: Readonly<Record<string, LanguageSource>>): Promise<DslDefinitions> {
  const entries = Object.entries(languages);
  const definitions: Record<string, string> = {};
  if (entries.length === 0) return { definitions, read: [] };
  const tsconfig = readPackTsconfig(packDir);
  const compilerOptions = resolutionOptions(tsconfig);
  for (const [name, { entry, inline = [] }] of entries) {
    const inlined = [...INLINED, ...inline];
    const isExternal = (id: string) =>
      isBuiltin(id) || (isPackageSpecifier(id) && !inlined.some((pkg) => id === pkg || id.startsWith(`${pkg}/`)));
    try {
      const code = await bundleDeclarations(path.join(packDir, entry), isExternal, compilerOptions);
      definitions[name] = `declare module "@app/defs/${name}" {\n${withoutRenameSuffixes(code)}\n}\n`;
    } catch (error) {
      throw new Error(`${name}: ${errorMessage(error)}`);
    }
  }
  const read = filesRead(
    packDir,
    entries.map(([, { entry }]) => path.join(packDir, entry)),
    tsconfig,
  );
  return { definitions, read };
}
