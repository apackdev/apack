// Shared by the package builds: the guard that every package a shipped module imports is declared in the manifest, and
// that the exports map was built.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { builtinModules } from 'node:module';
import { build } from 'esbuild';
import ts from 'typescript';
import { packageName } from '@apackdev/host/build/specifiers';
import { SOURCE_CONDITION } from '@apackdev/host/build/source-resolution';

/** Package name → files importing it, across a package's shipped modules. */
export class BareImports {
  private readonly imports = new Map<string, Set<string>>();
  private readonly srcDir: string;

  constructor(srcDir: string) {
    this.srcDir = srcDir;
  }

  /** Records a module's bare imports without bundling it (relative imports stay external). */
  async fromModule(contents: string, loader: 'js' | 'ts', resolveDir: string, importer: string): Promise<void> {
    await build({
      stdin: { contents, loader, resolveDir, sourcefile: importer },
      bundle: true,
      write: false,
      logLevel: 'silent',
      tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
      plugins: [
        {
          name: 'collect-bare-imports',
          setup: (b) => {
            b.onResolve({ filter: /^[^./]/ }, (args) => {
              const name = packageName(args.path);
              if (!this.imports.has(name)) this.imports.set(name, new Set());
              this.imports.get(name)!.add(path.relative(this.srcDir, importer));
              return { path: args.path, external: true };
            });
            b.onResolve({ filter: /^\./ }, (args) => ({ path: args.path, external: true }));
          },
        },
      ],
    });
  }

  /**
   * Records a declaration file's bare imports.
   *
   * Declarations can't go through esbuild like the JavaScript does: esbuild erases `import type`
   * before anything resolves, and in a `.d.ts` that is most of the file — so the imports this is
   * here to catch are exactly the ones it would drop. `ts.preProcessFile` is the scanner for this
   * job: it reports every specifier, type-only ones included, and knows what a comment is (a regex
   * over the text does not, and reads the examples in doc comments as imports).
   */
  fromDeclaration(contents: string, importer: string): void {
    const info = ts.preProcessFile(contents, true, true);
    // `/// <reference types="x" />` pulls in x's declarations as surely as an import does, and a
    // consumer without x in their tree fails the same way — so it counts as a dependency here.
    // `lib` references name TypeScript's own libs, not packages, so they are not included.
    for (const { fileName } of [...info.importedFiles, ...info.typeReferenceDirectives]) {
      if (fileName.startsWith('.') || fileName.startsWith('#')) continue;
      const name = packageName(fileName);
      if (!this.imports.has(name)) this.imports.set(name, new Set());
      this.imports.get(name)!.add(path.relative(this.srcDir, importer));
    }
  }

  /** Throws when a shipped module imports a package the manifest doesn't declare. */
  assertDeclared(
    manifest: { name: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string> },
    workspaceManifest: string,
  ): void {
    const declared = new Set([manifest.name, ...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})]);
    const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
    const undeclared = [...this.imports].filter(([name]) => !declared.has(name) && !builtins.has(name));
    if (undeclared.length === 0) return;
    throw new Error(
      `Shipped ${manifest.name} modules import packages its manifest does not declare:\n`
        + undeclared.map(([name, importers]) => `  ${name} <- ${[...importers].slice(0, 3).join(', ')}`).join('\n')
        + `\nAdd them to ${workspaceManifest} dependencies (or peerDependencies for host-shared libraries).`,
    );
  }
}

/** Throws when an exports target outside the source condition wasn't built. */
export function assertExportTargetsBuilt(pkgDir: string, exportsMap: Record<string, unknown>, distDir = path.join(pkgDir, 'dist')): void {
  const targets = (entry: unknown): string[] =>
    typeof entry === 'string'
      ? [entry]
      : Object.entries(entry as Record<string, unknown>).flatMap(([condition, t]) => (condition === SOURCE_CONDITION ? [] : targets(t)));
  // A build asks this of the tree it has just staged, before that tree is renamed over `dist` — so a target
  // naming `dist` is re-rooted at wherever the build actually wrote it. Checking after the swap would leave a
  // tree that failed this reading as the built one, which is worse than the window the swap closes.
  const resolved = (target: string): string => {
    const full = path.join(pkgDir, target);
    const underDist = path.relative(path.join(pkgDir, 'dist'), full);
    return underDist.startsWith('..') ? full : path.join(distDir, underDist);
  };
  const missing = Object.values(exportsMap)
    .flatMap(targets)
    .filter((t) => !fs.existsSync(resolved(t)));
  if (missing.length > 0) throw new Error(`Export targets were not built:\n  ${missing.join('\n  ')}`);
}

/** Files whose contents are declarations: tsc's `.d.ts`, and vue-tsc's `.d.vue.ts` for an SFC */
export const isDeclaration = (file: string): boolean => file.endsWith('.d.ts') || file.endsWith('.d.vue.ts');

/**
 * Writes the declarations of the sources in `folders`, as `tsc` would with `args`, which name the entries that lead there.
 *
 * An entry may import what stands elsewhere in its package. That is bundled, so whoever installs the package has no
 * declaration of it: none is written, and no type in it has to be one that another file can name.
 */
export function emitDeclarations(folders: readonly string[], args: readonly string[]): void {
  const { options, fileNames, errors } = ts.parseCommandLine([...args]);
  const program = ts.createProgram(fileNames, options);
  const isPublished = ({ fileName }: ts.SourceFile) =>
    folders.some((folder) => path.resolve(fileName).startsWith(path.join(folder, path.sep)));
  const problems = [
    ...errors,
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
    ...program
      .getSourceFiles()
      .filter(isPublished)
      .flatMap((file) => program.emit(file, undefined, undefined, true).diagnostics),
  ];
  if (problems.length === 0) return;
  const host = { getCurrentDirectory: () => process.cwd(), getCanonicalFileName: (file: string) => file, getNewLine: () => '\n' };
  throw new Error(`The declarations can't be written:\n${ts.formatDiagnostics(problems, host)}`);
}

/**
 * The declarations a consumer can reach: every `types` target the exports map names, and every declaration those import
 * by relative path, transitively. A bundled package has a few entries and tsc writes a declaration per module it
 * compiled, so the rest are files nothing can import, whose types are nobody's to resolve.
 *
 * One that names a file which isn't there is refused: a consumer gets `any` for what it declares, and passed over it
 * would leave everything behind it unread.
 */
export function reachableDeclarations(outDir: string, exportsMap: Record<string, { types?: string }>): string[] {
  const queue = Object.values(exportsMap).flatMap(({ types }) =>
    types === undefined ? [] : [{ file: path.join(outDir, types), from: 'the exports map' }],
  );
  if (queue.length === 0) throw new Error('The exports map names no declaration');
  const seen = new Set<string>();
  while (queue.length > 0) {
    const { file, from } = queue.pop()!;
    if (seen.has(file)) continue;
    if (!fs.existsSync(file)) throw new Error(`${from} names ${path.relative(outDir, file)}, a declaration that was not built`);
    seen.add(file);
    for (const { fileName } of ts.preProcessFile(fs.readFileSync(file, 'utf-8'), true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      queue.push({ file: path.resolve(path.dirname(file), fileName.replace(/\.js$/, '.d.ts')), from: path.relative(outDir, file) });
    }
  }
  return [...seen];
}

/**
 * Rewrites relative `./x.ts` specifiers to `./x.js` in emitted declarations.
 *
 * Source names the `.ts` file, and `rewriteRelativeImportExtensions` rewrites that to `.js` — but
 * only in emitted JavaScript, never in the `.d.ts` beside it. A published declaration was therefore
 * left saying `from './framework/index.ts'`, for a file that does not exist in `dist`.
 *
 * TypeScript would resolve that anyway, since it substitutes `.ts` → `.d.ts` in a specifier. But that relies
 * on the substitution, and packages on npm ship `.js` here, so anything that resolves declarations by a plainer rule
 * — a bundler, an editor's language server, a doc generator — is entitled to fail. `.js` resolves through the
 * ordinary JavaScript-to-declaration mapping instead, which needs no special case.
 *
 * Only relative specifiers ending in `.ts` change. `.vue` is left alone: @apackdev/ui's declarations
 * import `./Button.vue`, which resolves to the `button.d.vue.ts` beside it.
 *
 * The specifiers come from `ts.preProcessFile`, the scanner `fromDeclaration` uses, rather than a
 * regex over the text. A regex matching `from '...'` and `import('...')` reaches neither a bare
 * `import './x.ts';`, nor `declare module './x.ts'`, nor `import x = require('./x.ts')` — all of
 * which appear in declarations — and it rewrites the `import './x.ts'` in a doc comment, which is
 * not code. The scanner reports every form with its exact position and knows what a comment is.
 */
export function rewriteDeclarationExtensions(outDir: string): number {
  let changed = 0;
  for (const file of walk(outDir).filter(isDeclaration)) {
    const before = fs.readFileSync(file, 'utf-8');
    // A FileReference's `pos` is the opening quote and its `end` is `pos + fileName.length`, one short
    // of the closing quote, so the text is located from `pos` and the name's length rather than `end`.
    // Positions come in the scanner's order, not the file's, so rewrite from the end: an earlier edit
    // would shift every position after it.
    const relative = ts
      .preProcessFile(before, true, true)
      .importedFiles.filter(({ fileName }) => /^\.\.?\//.test(fileName) && fileName.endsWith('.ts'))
      .sort((a, b) => b.pos - a.pos);
    if (relative.length === 0) continue;
    let after = before;
    for (const { fileName, pos } of relative) {
      const start = pos + 1;
      const stop = start + fileName.length;
      // Cheap insurance against a TypeScript release moving these: a mismatch means the offsets no
      // longer mean what this assumes, and rewriting blind would corrupt every published declaration.
      if (before.slice(start, stop) !== fileName) {
        throw new Error(
          `${file}: expected "${fileName}" at ${start} but found "${before.slice(start, stop)}" — ts.preProcessFile's FileReference offsets have changed`,
        );
      }
      after = after.slice(0, start) + `${fileName.slice(0, -'.ts'.length)}.js` + after.slice(stop);
    }
    if (after !== before) {
      fs.writeFileSync(file, after);
      changed++;
    }
  }
  return changed;
}

export function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}
