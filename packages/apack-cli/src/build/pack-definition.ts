// A pack that is defined by a `pack.ts`, as its build reads it. The file is bundled with everything it imports, the
// bundle is run, and what it exports is the pack. It is the bundle the app loads, so what a build says of a pack it says
// of the code that runs.
//
// It runs in the build's own process. A build is a process of its own already, and compiling the pack's content calls
// functions the definition holds.
import * as fs from 'node:fs';
import { createRequire, SourceMap } from 'node:module';
import * as path from 'node:path';
import { getCallSites } from 'node:util';
import { describePackSource, listPack, typedDoors, type DescribedPack } from '@apackdev/pack-build';
import { PACK_FILE } from '@apackdev/pack-format';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { PACK_LAYOUT } from '@apackdev/host/packs';
import type { Pack } from '@apackdev/sdk/define';
import { _withDefinitionFiles } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { assertValidManifest } from '../utils';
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
  const described = describePackSource(root, runBundle(root, path.join(outputDir, PACK_LAYOUT.runtimeEntry)));
  assertValidManifest(described.manifest, PACK_FILE);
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

interface Place {
  readonly file: string;
  readonly line: number;
}

/** Runs the pack's bundle and answers the pack `pack.ts` exports, each of its definitions knowing the file it is in */
function runBundle(root: string, file: string): Pack {
  const bundle = fs.realpathSync(file);
  const map = new SourceMap(JSON.parse(fs.readFileSync(`${bundle}.map`, 'utf8')) as ConstructorParameters<typeof SourceMap>[0]);
  const sourceOf = (line: number, column: number): Place | undefined => {
    const at = map.findEntry(line - 1, column - 1);
    return 'originalSource' in at ? { file: path.resolve(path.dirname(bundle), at.originalSource), line: at.originalLine + 1 } : undefined;
  };
  const definedIn = () => {
    const site = getCallSites(20, { sourceMap: false }).find(({ scriptName }) => scriptName === bundle);
    return site && sourceOf(site.lineNumber, site.columnNumber)?.file;
  };

  const require = createRequire(bundle);
  delete require.cache[bundle];
  let exported: { default?: Pack };
  try {
    exported = _withDefinitionFiles(definedIn, () => require(bundle) as { default?: Pack });
  } catch (error) {
    const at = error instanceof Error ? thrownAt(error, bundle, root, sourceOf) : undefined;
    const where = at ? `${path.relative(root, at.file)}:${at.line}` : PACK_FILE;
    throw new Error(
      `${where} failed when it was imported: ${errorMessage(error)}. A module of a pack defines things and does nothing else until it is called`,
      { cause: error },
    );
  }

  const { default: pack } = exported;
  if (!pack?.definition) throw new Error(`${PACK_FILE} has to export its pack: export default definePack({ … })`);
  return pack;
}

/** Where in the pack's own source an error came from. A process that reads source maps has said so in the stack already */
function thrownAt(
  { stack = '' }: Error,
  bundle: string,
  root: string,
  sourceOf: (line: number, column: number) => Place | undefined,
): Place | undefined {
  for (const [, file, line, column] of stack.matchAll(/\(?((?:\/|[A-Za-z]:[\\/])[^()\n]*?):(\d+):(\d+)\)?$/gm)) {
    if (file === bundle) return sourceOf(Number(line), Number(column));
    if (file!.startsWith(`${root}${path.sep}`) && !file!.includes(`${path.sep}node_modules${path.sep}`)) {
      return { file: file!, line: Number(line) };
    }
  }
  return undefined;
}
