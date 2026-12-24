/**
 * A module of one's own is named by the file that is there: `./contract.ts` and `#generated/services.ts`, and neither
 * `./contract` nor `#generated/services.js`.
 *
 * Node resolves nothing else in a module, and what guesses the rest differs from tool to tool. The extension is `.ts` because
 * that is the file there is: a pack is bundled and not written out module by module, and `tsc`, `vue-tsc`, Vite and esbuild
 * all resolve it.
 *
 * The rule is here and finding the specifiers is the caller's, who has a syntax tree of the file already: `own-modules` for
 * every pack (`apack pack build`, `validate` and `test`), and the lint rule `apack/file-names` for this repository.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readSubpathImports } from './subpath-imports.ts';

/** What a module may end in, source first, so `data.ts` is named before the `data.json` beside it. Only the advice looks for one */
const MODULE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.vue', '.js', '.mjs', '.cjs', '.json'];

/** A module extension at the end of a path */
const TRAILING_EXTENSION = new RegExp(`(${MODULE_EXTENSIONS.join('|')})$`.replace(/\./g, '\\.'));

/** Not `existsSync`, which is true of a folder */
const isFile = (target: string): boolean => fs.statSync(target, { throwIfNoEntry: false })?.isFile() ?? false;

/** `<dir>/events` -> `<dir>/events.ts`, and `<dir>/repository` -> `<dir>/repository/index.ts` */
const fileAt = (base: string): string | undefined =>
  ['', ...MODULE_EXTENSIONS, ...MODULE_EXTENSIONS.map((extension) => `${path.sep}index${extension}`)]
    .map((ending) => base + ending)
    .find(isFile);

/** One module a source names, as the caller's reader found it: `file` is relative to the package */
export interface OwnModuleSpecifier {
  readonly file: string;
  readonly specifier: string;
}

/**
 * Those of `found` that name no file while one is there, each with what it should say. Every specifier of a source may be
 * passed. One that names nothing at all is left to whatever loads it, which says so with more context, and so is a `#` name
 * the package doesn't declare: `'#3B82F6'` is a colour.
 */
export function ownModuleFindings<T extends OwnModuleSpecifier>(
  packageDir: string,
  found: Iterable<T>,
): (T & { readonly named: string })[] {
  const all = [...found];
  // Most files name nothing by `#`, and a linter asks this of every file there is
  const imports = all.some(({ specifier }) => specifier.startsWith('#')) ? readSubpathImports(packageDir) : {};
  return all.flatMap((each) => {
    const { file, specifier } = each;
    const target = packTargetOf(packageDir, imports, path.resolve(packageDir, file), specifier);
    if (target === undefined || isFile(target)) return [];
    const base = target.replace(TRAILING_EXTENSION, '');
    const there = fileAt(base);
    if (there === undefined) return [];
    const ending = there.slice(base.length).split(path.sep).join('/');
    return [{ ...each, named: specifier.replace(TRAILING_EXTENSION, '') + ending }];
  });
}

/**
 * The path a specifier of the package's own names, whether a file is there or not: a relative one, or a `#` subpath by its
 * `package.json` `imports`. Undefined for any other, an `@/` alias included, which only TypeScript would read.
 */
export function packTargetOf(packageDir: string, imports: Record<string, string>, from: string, specifier: string): string | undefined {
  if (specifier.startsWith('.')) return path.resolve(path.dirname(from), specifier);
  if (!specifier.startsWith('#')) return undefined;
  const exact = imports[specifier];
  if (exact !== undefined) return path.resolve(packageDir, exact);
  // Node takes the longest pattern that matches, whatever order they are declared in
  const [pattern, target] =
    Object.entries(imports)
      .filter(([name, to]) => name.endsWith('/*') && to.endsWith('/*') && specifier.startsWith(name.slice(0, -1)))
      .sort(([a], [b]) => b.length - a.length)[0] ?? [];
  return pattern && target && path.resolve(packageDir, target.slice(0, -1) + specifier.slice(pattern.length - 1));
}
