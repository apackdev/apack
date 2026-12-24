// A pack that is defined by a `pack.ts`, as its build reads it. The file is bundled with everything it imports, the
// bundle is run, and what it exports is the pack. It is the bundle the app loads, so what a build says of a pack it says
// of the code that runs.
//
// It runs in the build's own process. A build is a process of its own already, and compiling the pack's content calls
// functions the definition holds.
import * as fs from 'node:fs';
import { createRequire, registerHooks, SourceMap } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getCallSites } from 'node:util';
import { describePackSource, listPack, typedDoors, type DescribedPack, type SourcePlace } from '../pack-build/index.ts';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { SOURCE_CONDITION } from '@apackdev/host/build/source-resolution';
import { PACK_LAYOUT, settingsDefinitionProblems } from '@apackdev/host/packs';
import type { Pack, ScriptDefinition } from '@apackdev/sdk/define';
import { _withDefinitionFiles, PackDefinitionError } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { bundlePackRuntime, type BundleOptions } from './be-bundler.ts';
import { writeGenerated } from './generated-files.ts';

export interface PackDefinition extends DescribedPack {
  /** The files it was read from */
  readonly read: readonly string[];
}

/**
 * The doors a pack's own modules import, `#generated/ears.ts` among them. Its folder says all there is in them, so they
 * are written before any of it is bundled.
 */
export const writeTypedDoors = (root: string): number => writeGenerated(root, typedDoors(listPack(root)));

/**
 * Bundles the backend of the pack at `root` into `outputDir` and describes the pack it defines. Its typed doors are
 * there, and the caller holds the pack's build lock, as for everything here.
 */
export async function bundleDefinedPack(root: string, outputDir: string, { release = false }: BundleOptions = {}): Promise<PackDefinition> {
  if (release) {
    // Not read from the minified one: that maps to no source, and a script runs from the text its manifest gives of it
    const definition = await readPackDefinition(root);
    await bundlePackRuntime(root, outputDir, { release });
    return definition;
  }
  const read = await bundlePackRuntime(root, outputDir);
  const { pack, writtenAt } = runBundle(root, path.join(outputDir, PACK_LAYOUT.runtimeEntry));
  const described = describePackSource(root, pack, writtenAt);
  const problems = settingsDefinitionProblems(described.manifest);
  if (problems.length > 0) throw new PackDefinitionError(described.manifest.id, problems);
  return { ...described, read };
}

/** Describes the pack at `root` without building it. All it writes is the typed doors */
export async function readPackDefinition(root: string): Promise<PackDefinition> {
  // In the pack's own folder, from where its packages resolve
  const bundled = path.join(root, PACK_WORK_DIR, 'definition');
  using cleanup = new DisposableStack();
  cleanup.defer(() => fs.rmSync(bundled, { recursive: true, force: true, maxRetries: 5 }));
  writeTypedDoors(root);
  return await bundleDefinedPack(root, bundled);
}

interface LoadedPack {
  readonly pack: Pack;
  /** Where the pack's own source has a function of the bundle */
  writtenAt(run: ScriptDefinition['run']): SourcePlace | undefined;
}

/** Runs the pack's bundle and answers the pack `pack.ts` exports, each of its definitions knowing the file it is in */
function runBundle(root: string, file: string): LoadedPack {
  const bundle = fs.realpathSync(file);
  const map = new SourceMap(JSON.parse(fs.readFileSync(`${bundle}.map`, 'utf8')) as ConstructorParameters<typeof SourceMap>[0]);
  const sourceOf = (line: number, column: number): SourcePlace | undefined => {
    const at = map.findEntry(line - 1, column - 1);
    if (!('originalSource' in at)) return undefined;
    return { file: path.resolve(path.dirname(bundle), at.originalSource), line: at.originalLine + 1, column: at.originalColumn + 1 };
  };
  const definedIn = () => {
    const site = getCallSites(20, { sourceMap: false }).find(({ scriptName }) => scriptName === bundle);
    return site && sourceOf(site.lineNumber, site.columnNumber)?.file;
  };

  resolveAsImports(bundle);
  const require = createRequire(bundle);
  delete require.cache[bundle];
  let exported: { default?: Pack };
  try {
    exported = _withDefinitionFiles(definedIn, () => require(bundle) as { default?: Pack });
  } catch (error) {
    const at = error instanceof Error ? thrownAt(error, bundle, root, sourceOf) : undefined;
    const where = at ? `${path.relative(root, at.file).split(path.sep).join('/')}:${at.line}` : PACK_FILE;
    // Node says in lines of its own which files asked for a module that isn't there: here that is the bundle, which nobody wrote
    const [reason] = errorMessage(error).split('\nRequire stack:');
    throw new Error(
      `${where} failed when it was imported: ${reason}. A module of a pack defines things and does nothing else until it is called`,
      { cause: error },
    );
  }

  const { default: pack } = exported;
  if (!pack?.definition) throw new Error(`${PACK_FILE} has to export its pack: export default definePack({ … })`);

  const code = fs.readFileSync(bundle, 'utf8');
  return {
    pack,
    writtenAt(run) {
      const start = code.indexOf(run.toString());
      if (start === -1) return undefined;
      const before = code.slice(0, start).split('\n');
      return sourceOf(before.length, before.at(-1)!.length + 1);
    },
  };
}

/**
 * Has what the bundle requires found as an import of the pack is: `@apackdev/state` is published for `import` alone, and a
 * pack is built against the SDK's `dist`, in a process that reads this repository's source as well. The app hands a bundle
 * its own copies instead. It holds until the process ends, since the bundle runs a module it imports with `import()`, and
 * what that one requires, only when it is asked for.
 */
function resolveAsImports(bundle: string): void {
  const parentURL = pathToFileURL(bundle).href;
  registerHooks({
    resolve: (specifier, context, next) => {
      if (context.parentURL !== parentURL) return next(specifier, context);
      return next(specifier, { ...context, conditions: [...context.conditions.filter((name) => name !== SOURCE_CONDITION), 'import'] });
    },
  });
}

/** Where in the pack's own source an error came from. A process that reads source maps has said so in the stack already */
function thrownAt(
  { stack = '' }: Error,
  bundle: string,
  root: string,
  sourceOf: (line: number, column: number) => SourcePlace | undefined,
): SourcePlace | undefined {
  for (const [, file, line, column] of stack.matchAll(/\(?((?:\/|[A-Za-z]:[\\/])[^()\n]*?):(\d+):(\d+)\)?$/gm)) {
    if (file === bundle) return sourceOf(Number(line), Number(column));
    if (file!.startsWith(`${root}${path.sep}`) && !file!.includes(`${path.sep}node_modules${path.sep}`)) {
      return { file: file!, line: Number(line), column: Number(column) };
    }
  }
  return undefined;
}
