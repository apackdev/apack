// Builds @apackdev/ui's dist/: tsdown compiles the components and modules to ESM (with the CSS each
// component imports), and vue-tsc typechecks them and emits per-module declarations. package.json's exports resolve
// source under the @apackdev/source condition (the repo's own configs) and dist otherwise.
//
//   tsx ../../scripts/build-ui-package.ts .     (from packages/ui)
//
// Separate from build-package.ts, which is plain tsc: the two share no steps beyond the shipped-imports
// check. It lives here rather than in the package because it takes `replaceDir` of @apackdev/host, and a package's own
// scripts import no package above their layer. The exports helpers stay with the package, since
// `npm run exports:update -w @apackdev/ui` runs them too.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { BareImports, assertExportTargetsBuilt, isDeclaration, rewriteDeclarationExtensions, walk } from './lib/published-imports.ts';
import { computeExports, pkgDir, publicStylesheets } from '../packages/ui/scripts/exports.ts';
import { replaceDir } from '@apackdev/host/replace-dir';

const outDir = path.join(pkgDir, 'dist');
/**
 * Built here and renamed over `dist` at the end; `scripts/build-package.ts` says why, and `.temp/` is ignored. It lies as
 * deep as `dist`, since a source map names its sources by their path from where it was written
 */
const stagedDir = path.join(pkgDir, '.temp');
const require = createRequire(import.meta.url);
const run = (bin: string, args: string[]) => execFileSync(process.execPath, [bin, ...args], { stdio: 'inherit', cwd: pkgDir });

/** Every source that a map names is there: a stack trace is read by it, and so is whose code a pack's bundle carries */
function assertMappedSourcesExist(): void {
  const maps = walk(stagedDir).filter((file) => file.endsWith('.js.map'));
  if (maps.length === 0) throw new Error('The kit was built without source maps');
  for (const file of maps) {
    const { sources } = JSON.parse(fs.readFileSync(file, 'utf-8')) as { sources: string[] };
    const map = path.join(outDir, path.relative(stagedDir, file));
    const missing = sources.find((source) => !fs.existsSync(path.resolve(path.dirname(map), source)));
    if (missing) throw new Error(`${path.relative(pkgDir, map)} would name ${missing}, which isn't there`);
  }
}

async function main(): Promise<void> {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf-8'));
  if (!isDeepStrictEqual(pkg.exports, computeExports())) {
    throw new Error('packages/ui/package.json exports are out of date with src/. Run: npm run exports:update -w @apackdev/ui');
  }
  fs.rmSync(stagedDir, { recursive: true, force: true });
  fs.mkdirSync(stagedDir, { recursive: true });

  // Both compilers take their output directory from a config file, and both let a flag override it
  run(path.join(path.dirname(require.resolve('tsdown/package.json')), 'dist', 'run.mjs'), [
    '--config',
    'tsdown.config.ts',
    '--log-level',
    'warn',
    '--out-dir',
    stagedDir,
  ]);

  // Typechecks the SFCs and emits declarations for them and the .ts modules
  run(require.resolve('vue-tsc/bin/vue-tsc.js'), ['-p', 'tsconfig.package.json', '--outDir', stagedDir]);
  // vue-tsc names SFC declarations X.vue.d.ts. TypeScript resolves an import of './X.vue' inside
  // another declaration file to X.d.vue.ts under node16/nodenext, so use that name.
  for (const file of walk(stagedDir).filter((f) => f.endsWith('.vue.d.ts'))) {
    fs.renameSync(file, file.replace(/\.vue\.d\.ts$/, '.d.vue.ts'));
  }

  // rewriteRelativeImportExtensions rewrites the emitted JS but not the declarations beside it
  rewriteDeclarationExtensions(stagedDir);

  for (const name of publicStylesheets()) fs.copyFileSync(path.join(pkgDir, 'src', name), path.join(stagedDir, name));

  // Every package the compiled modules import must be declared — declarations included, since a type-only import is
  // erased from the JS and would go unseen
  const bareImports = new BareImports(stagedDir);
  for (const file of walk(stagedDir).filter((f) => f.endsWith('.js') || isDeclaration(f))) {
    const contents = fs.readFileSync(file, 'utf-8');
    if (isDeclaration(file)) bareImports.fromDeclaration(contents, file);
    else await bareImports.fromModule(contents, 'js', path.dirname(file), file);
  }
  bareImports.assertDeclared(pkg, 'packages/ui/package.json');
  assertExportTargetsBuilt(pkgDir, pkg.exports, stagedDir);
  assertMappedSourcesExist();
  replaceDir(stagedDir, outDir);
  console.log(`Built ${pkg.name}@${pkg.version} into ${path.relative(process.cwd(), outDir)}`);
}

await main();
