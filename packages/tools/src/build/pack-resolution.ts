/**
 * The pack rule `source-resolution`: a pack compiles against the packages' published `dist`, the one layout its author has.
 *
 * Both bundlers do so whatever the pack's config says, since esbuild knows no `customConditions`. `tsc` and Vitest honour
 * them, so a pack linked to a checkout that turns `@apackdev/source` on is checked and tested against one thing and ships
 * another. Of `tsc` it is asked where an import lands, which covers every way there: an `extends`, a `paths`, a reference.
 * Nothing says that of a Vitest config before the run, so its text is read.
 *
 * `assertSourceResolution` (`@apackdev/host/build/source-resolution`) asks the opposite of a process of the app's.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SOURCE_CONDITION, SOURCE_PACKAGES } from '@apackdev/host/build/source-resolution';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ts from 'typescript';
import { readSource } from './pack-sources.ts';
import { readPackTsconfig } from './pack-tsconfig.ts';
import type { PackWideFinding } from './pack-rules.ts';

/** The package a file belongs to: the nearest directory at or above it holding a `package.json` */
function packageRootOf(file: string): string | undefined {
  let dir = path.dirname(file);
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

/**
 * Each `@apackdev` package that the pack's `tsconfig.json` resolves to its source, and where. `unreadable` says why that is not
 * known: a pack whose config can't be read was not checked. A package that the pack doesn't have is none
 */
export function packResolvesSource(packDir: string): { resolved: { specifier: string; resolved: string }[]; unreadable?: string } {
  let options: ts.CompilerOptions | undefined;
  try {
    options = readPackTsconfig(packDir)?.options;
  } catch (error) {
    return { resolved: [], unreadable: `${errorMessage(error)}, so where its imports resolve is not known` };
  }
  if (!options) return { resolved: [] };
  // Any file of the pack's source, there or not: a package is looked for from its folder upwards
  const from = path.join(packDir, 'src', 'index.ts');
  // TypeScript answers a real path, and on a Mac a temporary folder's differs from the one it is reached by
  const base = fs.realpathSync(packDir);
  const resolved = SOURCE_PACKAGES.flatMap((specifier) => {
    const file = ts.resolveModuleName(specifier, from, options, ts.sys).resolvedModule?.resolvedFileName;
    if (file === undefined) return [];
    const root = packageRootOf(file);
    if (root === undefined || !file.startsWith(path.join(root, 'src') + path.sep)) return [];
    return [{ specifier, resolved: path.relative(base, file).split(path.sep).join('/') }];
  });
  return { resolved };
}

/** A pack's own Vite and Vitest configs, in whichever language */
const PACK_CONFIG = /^(?:vite|vitest)\.(?:config|workspace)\.[cm]?[jt]s$/;

/** Each of those that names the condition, as a string and not in a comment: a config has no other reason to */
export function configsNamingSourceCondition(packDir: string): PackWideFinding[] {
  return fs
    .readdirSync(packDir)
    .filter((name) => PACK_CONFIG.test(name))
    .sort()
    .flatMap((name) =>
      readSource(path.join(packDir, name))
        .visit((node) => (ts.isStringLiteralLike(node) && node.text === SOURCE_CONDITION ? [node.text] : undefined))
        .map(({ line, what }) => ({ what, at: { file: name, line } })),
    );
}
