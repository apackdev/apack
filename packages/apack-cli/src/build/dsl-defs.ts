// What the app's script editors complete against: for each `extensions.dsl` entry, the declarations its module exports,
// bundled into one text. The pack's snapshot carries them, so an editor reads them as data.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isBuiltin } from 'node:module';
import type { Plugin } from 'rollup';
import type ts from 'typescript';
import type { PackManifest } from '@apackdev/pack-format';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { readPackTsconfig } from './pack-tsconfig.ts';

/** A package specifier (`vue`, `node:fs`), rather than a path or one of the pack's own `#` subpaths */
const isPackageSpecifier = (id: string): boolean => !/^[.#\0]/.test(id) && !path.isAbsolute(id);

/**
 * Rollup renames a symbol whose name is taken (`Foo$1`), often by a global the declarations shadow anyway; those
 * suffixes only confuse completions, so they're dropped. A name two bundled declarations share keeps its suffixes:
 * dropping them would merge the declarations (the engine's `EARS` namespace with the SDK's), and the first one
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
export function withValuesOfTypes(code: string): string {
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
function resolutionOptions(packDir: string): ts.CompilerOptions {
  const { baseUrl, paths, pathsBasePath, module, moduleResolution, target, jsx } = readPackTsconfig(packDir)?.options ?? {};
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
  load(id) {
    this.addWatchFile(id);
    return fs.readFileSync(id, 'utf8');
  },
};

/** One entry's declarations with the modules it imports inlined, but for those `isExternal` leaves as imports, and the files it read */
async function bundleDeclarations(
  input: string,
  isExternal: (id: string) => boolean,
  compilerOptions: ts.CompilerOptions,
): Promise<{ code: string; read: string[] }> {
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
  return { code: withAnyIcon(withValuesOfTypes(output[0].code)), read: bundle.watchFiles };
}

/** The packages every pack's definitions are written with: ours, and the engine, whose types `@apackdev/sdk/ears` passes on */
const INLINED = ['@apackdev', '@elmdb/ears'];

/**
 * The definitions of each DSL type an editor edits, by name, each wrapped as the `@app/defs/<name>` module that editor
 * compiles its code against. With them, the files they were read from.
 *
 * Monaco has no node_modules, so a declaration it can't resolve is a silently missing completion: the
 * pack's own modules and `INLINED` are inlined, and `inline` adds further packages (the AI SDK's, for
 * `services.inference`). Everything else stays an import.
 */
export async function bundleDslDefs(
  packDir: string,
  manifest: PackManifest,
): Promise<{ definitions: Record<string, string>; read: string[] }> {
  const entries = Object.entries(manifest.extensions?.dsl ?? {});
  const definitions: Record<string, string> = {};
  const files: string[] = [];
  if (entries.length === 0) return { definitions, read: files };
  const compilerOptions = resolutionOptions(packDir);
  for (const [name, { entry, inline = [] }] of entries) {
    const inlined = [...INLINED, ...inline];
    const isExternal = (id: string) =>
      isBuiltin(id) || (isPackageSpecifier(id) && !inlined.some((pkg) => id === pkg || id.startsWith(`${pkg}/`)));
    try {
      const { code, read } = await bundleDeclarations(path.join(packDir, entry), isExternal, compilerOptions);
      definitions[name] = `declare module "@app/defs/${name}" {\n${withoutRenameSuffixes(code)}\n}\n`;
      files.push(...read);
    } catch (error) {
      throw new Error(`${name}: ${errorMessage(error)}`);
    }
  }
  return { definitions, read: files };
}
