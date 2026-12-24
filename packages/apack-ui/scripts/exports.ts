// @apackdev/ui's exports map lists every public module with its types (no wildcards). This computes
// it from src/; run directly to write it into package.json. build-package fails when it's stale.
// Public modules are the .ts files, except specs and tests (*.spec.ts, *.test.ts) and modules under
// an internal/ directory. A component is public through its entry module (design/Button.ts
// re-exporting ./Button.vue), so its export resolves to a TypeScript file in the monorepo too;
// SFCs without one are internal. A stylesheet at the root of src is public too, for the window to load; one beside a
// component is that component's.
//
//   npm run exports:update -w @apackdev/ui   (writes the exports map)
//   npm run exports:check -w @apackdev/ui    (--check: fails on a stale map)
import * as fs from 'node:fs';
import * as path from 'node:path';
// `@apackdev/host/build/source-resolution` owns this for everyone else: @apackdev/ui is under @apackdev/host and does not
// depend on it
const SOURCE_CONDITION = '@apackdev/source';

const walk = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

export const pkgDir = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(pkgDir, 'src');

/** Whether a module under src (relative path) is published */
export function isPublicModule(rel: string): boolean {
  return /(?<!\.d|\.spec|\.test)\.ts$/.test(rel) && !rel.split(path.sep).slice(0, -1).includes('internal');
}

/** Public modules: export subpath (without `./`) → source file relative to the package. */
export function computeEntries(src = srcDir): Record<string, string> {
  const entries: Record<string, string> = {};
  const modules = walk(src)
    .map((file) => path.relative(src, file))
    .filter(isPublicModule);
  for (const rel of modules.map((file) => file.split(path.sep).join('/')).sort()) {
    entries[rel.replace(/\.ts$/, '')] = `src/${rel}`;
  }
  return entries;
}

/** The public stylesheets, relative to src. The build copies them to dist as they are. */
export function publicStylesheets(src = srcDir): string[] {
  return fs
    .readdirSync(src)
    .filter((name) => name.endsWith('.css'))
    .sort();
}

export function computeExports(src = srcDir): Record<string, unknown> {
  const exportsMap: Record<string, unknown> = { './package.json': './package.json' };
  for (const [name, source] of Object.entries(computeEntries(src))) {
    exportsMap[`./${name}`] = { [SOURCE_CONDITION]: `./${source}`, types: `./dist/${name}.d.ts`, default: `./dist/${name}.js` };
  }
  for (const name of publicStylesheets(src)) exportsMap[`./${name}`] = { [SOURCE_CONDITION]: `./src/${name}`, default: `./dist/${name}` };
  return exportsMap;
}

// Run as a script, also through a symlinked path
if (process.argv[1] && import.meta.filename === fs.realpathSync(process.argv[1])) {
  const manifestPath = path.join(pkgDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  if (process.argv.includes('--check')) {
    if (JSON.stringify(pkg.exports) !== JSON.stringify(computeExports())) {
      console.error('packages/apack-ui/package.json exports are out of date with src/. Run: npm run exports:update -w @apackdev/ui');
      process.exit(1);
    }
    console.log('@apackdev/ui exports are up to date');
  } else {
    pkg.exports = computeExports();
    fs.writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + '\n');
    console.log(`Wrote ${Object.keys(pkg.exports).length} exports to package.json`);
  }
}
