// A build of a pack: its sources compiled into `dist`, all of it or nothing.
//
// One build is one process. It takes the pack's build lock, reads what the pack and its packages are, builds into
// `.apack/build`, reads them again, and only then renames the result over `dist`. So a build that failed, was interrupted
// or had its sources changed under it leaves the `dist` there was. What it built is in a receipt beside the output
// (`@apackdev/host/build/pack-receipt`), which is how the next build knows there is nothing to do.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  buildPackConfigFromManifest,
  compileHelp,
  compilePack,
  entitiesWithoutShapes,
  GENERATED_ENTITY_DESTINATIONS_FILE,
  GENERATED_EVENT_CONTRACTS_FILE,
  isDefinedPack,
  type DescribedPack,
} from '@apackdev/pack-build';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackSnapshot } from '@apackdev/pack-format';
import { discoverDevPackFrontends } from '@apackdev/host/build/discover';
import {
  changedPackBuildInputs,
  packBuildInputsHash,
  readPackBuildInputs,
  readPackReceipt,
  staleBuildReason,
  untrackedReads,
  writePackReceipt,
  type PackBuildInputs,
} from '@apackdev/host/build/pack-receipt';
import { PACK_BUILD_STAGING_DIR } from '@apackdev/host/build/pack-workdir';
import { PACK_LAYOUT, readPackBuild, readPackIntegrity, sealPackBuild } from '@apackdev/host/packs';
import { recoverReplacedDir, replaceDir } from '@apackdev/host/replace-dir';
import { _packEntityTypes, _packRelationTypes, _packRoles } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { bundlePackRuntime, bundlePackWorkers } from './be-bundler.ts';
import { holdPackBuildLock } from './build-lock.ts';
import { checkoutFor } from './checkout-packages.ts';
import { generatePackModules } from './codegen.ts';
import { bundleDslDefs } from './dsl-defs.ts';
import { bundlePackFE, findFEEntry } from './fe-bundler.ts';
import { isGenerated, replaceGenerated } from './generated-files.ts';
import { keptDslDefs, type KeptDefinitions } from './kept-definitions.ts';
import { bundleDefinedPack, writeTypedDoors } from './pack-definition.ts';
import { loadPackModules } from './pack-modules.ts';
import { refusePackRuleViolations } from './pack-rules.ts';
import { timedStages } from './stages.ts';
import { readValidManifest, sdkVersion } from '../utils';

export interface PackBuildOptions {
  /** For the development loop: no pack rules, and no frontend bundle for a pack the app's dev server compiles from source */
  dev?: boolean;
  /** With `dev`: that bundle too, for an app that has no dev server */
  frontend?: boolean;
  /** Minified and without source maps, as a pack is published */
  release?: boolean;
  /** Build, codegen and the script editors' definitions included, although nothing changed */
  force?: boolean;
}

/** Builds the pack at `root` into its `dist`, unless that is already the build its sources ask for */
export async function buildPack(
  root: string,
  { dev = false, frontend = false, release = false, force = false }: PackBuildOptions = {},
): Promise<void> {
  const options = [...(dev ? ['--dev'] : []), ...(frontend ? ['--frontend'] : []), ...(release ? ['--release'] : [])];
  using _lock = await holdPackBuildLock(root, {
    what: ['apack pack build', ...options].join(' '),
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  const dist = path.join(root, 'dist');
  const staged = path.join(root, PACK_BUILD_STAGING_DIR);
  // The lock says no build is running, so whatever one left here was killed
  recoverReplacedDir(path.dirname(staged), dist);
  fs.rmSync(staged, { recursive: true, force: true, maxRetries: 5 });

  const { stage, elapsed } = timedStages();
  const inputs = await stage(
    'inputs',
    () => readPackBuildInputs(root),
    ({ files }) => `${Object.keys(files).length} files`,
  );
  const isDefined = isDefinedPack(root);
  /** What the pack says of itself: an `apack.json` before anything is built, a `pack.ts` once its bundle has run */
  let pack: BuiltPack | undefined = isDefined ? undefined : { manifest: readValidManifest(root) };
  await stage(
    'codegen',
    () => (pack ? generatePackModules(root, pack.manifest, inputs, { force }) : writeTypedDoors(root)),
    (written) => (written > 0 ? `${written} files` : 'up to date'),
  );
  if (!force && isBuilt(root, inputs, options) && (!isDefined || isGenerated(root, inputs))) {
    console.log('dist/ is up to date (use --force to build it again)');
    return;
  }

  using leftovers = new DisposableStack();
  leftovers.defer(() => fs.rmSync(staged, { recursive: true, force: true, maxRetries: 5 }));
  const failures: string[] = [];
  /** Runs a stage and keeps its failure for the end, so an author fixes everything in one pass rather than one build each */
  const attempt = <T>(...[name, run, produced]: Parameters<typeof stage<T>>): Promise<T | undefined> =>
    stage(name, run, produced).catch((error: unknown) => {
      failures.push(`${name}: ${errorMessage(error)}`);
      return undefined;
    });

  const warnings: string[] = [];
  /** Every file the stages below used, to hold against the inputs once they are done */
  const read = new Set<string>();
  const used = (files: Iterable<string>) => {
    for (const file of files) read.add(file);
  };

  if (!dev) await attempt('rules', () => refusePackRuleViolations(root));

  await attempt('backend', async () => {
    if (isDefined) {
      const { read: bundled, warnings: found, ...defined } = await bundleDefinedPack(root, staged, { release });
      used(bundled);
      warnings.push(...found);
      replaceGenerated(root, defined.generated, inputs);
      pack = defined;
    } else used(await bundlePackRuntime(root, staged, { release }));
    const workers = pack!.manifest.build?.workers ?? {};
    if (Object.keys(workers).length > 0) used(await bundlePackWorkers(root, staged, workers, { release }));
  });
  // Nothing is known of a pack whose `pack.ts` didn't run
  if (!pack) throw buildFailure(failures);
  const built = pack;
  const { manifest } = built;

  const declared = await attempt('snapshot', () => packSnapshot(root, built));

  await attempt(
    'content',
    async () => {
      const content = await compileContent(root, built, path.join(staged, PACK_LAYOUT.contentDir));
      warnings.push(...content.warnings);
      used(content.read);
      return content.counts;
    },
    (counts) =>
      Object.entries(counts)
        .map(([key, count]) => `${count} ${key}`)
        .join(', '),
  );

  const { documents } = built;
  if (documents !== undefined) {
    const pages = Object.keys(inputs.files).filter((file) => file.startsWith(`${documents}/`));
    await attempt(
      'documents',
      () =>
        copyFrom(
          path.join(root, documents),
          pages.map((file) => file.slice(documents.length + 1)),
          path.join(staged, PACK_LAYOUT.documentsDir),
        ),
      () => `${pages.length} files`,
    );
  }

  const defs = await attempt(
    'definitions',
    async () => {
      const made: KeptDefinitions = dev && !force ? await keptDslDefs(root, manifest, inputs) : await bundleDslDefs(root, manifest);
      used(made.read);
      return made;
    },
    ({ definitions, kept }) => (kept ? 'kept: nothing they are made from changed' : Object.keys(definitions).join(', ')),
  );

  const entryPoint = findFEEntry(root);
  if (entryPoint) {
    const outputDir = path.join(staged, PACK_LAYOUT.runtimeDir);
    await attempt(
      'frontend',
      async () => {
        const fromSource = dev && !frontend && servedFromSource(root, entryPoint);
        if (fromSource) writeFrontendStandIn(outputDir, manifest.id);
        else used(await bundlePackFE({ packDir: root, outputDir, entryPoint, build: manifest.build, release }));
        return fromSource;
      },
      (fromSource) => (fromSource ? "left out: the app's dev server compiles it from source" : undefined),
    );
  }

  // Read again after the last stage that reads them: output of files that moved is neither build's
  const changed = changedPackBuildInputs(inputs, readPackBuildInputs(root));
  if (changed.length > 0) failures.unshift(changedInputsProblem(changed));
  const untracked = untrackedReads(root, inputs, read);
  if (untracked.length > 0) failures.push(untrackedReadsProblem(untracked));
  if (failures.length > 0) throw buildFailure(failures);

  await stage('seal', () => {
    const snapshot: PackSnapshot = {
      ...declared!,
      ...(defs && Object.keys(defs.definitions).length > 0 && { dslDefinitions: defs.definitions }),
    };
    const file = path.join(staged, PACK_LAYOUT.snapshot);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
    sealPackBuild(staged, manifest, snapshot.sdkVersion);
    writePackReceipt(staged, { inputs: packBuildInputsHash(inputs), options, revision: readPackBuild(staged).revision });
    replaceDir(staged, dist);
  });

  for (const warning of warnings) console.warn(`! ${warning}`);
  const unshaped = entitiesWithoutShapes(manifest);
  if (unshaped.length > 0) console.log(`These entities declare no shape, so their fields read as unknown values: ${unshaped.join(', ')}`);
  console.log(`dist/ is ${manifest.name} v${manifest.version}, built in ${(elapsed() / 1000).toFixed(1)} s`);
}

const buildFailure = (failures: readonly string[]): Error =>
  new Error(`Build failed, and dist/ is as it was:\n${failures.map((failure) => `  - ${failure}`).join('\n')}`);

/**
 * What a build knows of the pack it makes. The rest of it is worked out from the manifest and from what was generated for
 * a pack that is declared by an `apack.json`.
 */
type BuiltPack = Pick<DescribedPack, 'manifest'>
  & Partial<Pick<DescribedPack, 'content' | 'documents' | 'entityDestinations' | 'eventContracts'>>;

/** Whether `dist` is what this build would make: of these inputs, by this SDK, and with what these options ask for */
function isBuilt(root: string, inputs: PackBuildInputs, asked: readonly string[]): boolean {
  if (staleBuildReason(root, inputs) !== undefined) return false;
  const dist = path.join(root, 'dist');
  const { options } = readPackReceipt(dist)!;
  // A complete build holds everything a development one does, and that with the frontend everything one without it does
  const enough = isDeepStrictEqual(options, asked) || (asked.includes('--dev') && (options.length === 0 || options.includes('--frontend')));
  return enough && readPackIntegrity(dist).sdkVersion === sdkVersion();
}

/**
 * The pack's content sources, compiled into `outputDir`: how many items of each, what the author should look at, and the
 * modules it ran
 */
async function compileContent(
  root: string,
  { manifest, content }: BuiltPack,
  outputDir: string,
): Promise<{ counts: Record<string, number>; warnings: string[]; read: Iterable<string> }> {
  const { sources = {}, datasets = {} } = manifest.content ?? {};
  if (Object.keys(sources).length + Object.keys(datasets).length === 0) {
    fs.mkdirSync(outputDir, { recursive: true });
    return { counts: {}, warnings: [], read: [] };
  }
  await using modules = await loadPackModules(root);
  const compiled = await compilePack({
    packDir: root,
    outputDir,
    packConfig: content ?? (await buildPackConfigFromManifest(manifest, root)),
    importModule: modules.importModule,
    log: () => {},
  });
  return { ...compiled, read: modules.read };
}

/** Copies these files of a folder, each by its path in it */
function copyFrom(folder: string, files: readonly string[], to: string): void {
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true });
    fs.copyFileSync(path.join(folder, file), path.join(to, file));
  }
}

/** What the app is told of the pack without running it */
function packSnapshot(root: string, { manifest, entityDestinations, eventContracts }: BuiltPack): PackSnapshot {
  const readGenerated = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf-8'));
  return {
    declarationRevision: _declarationRevision(manifest),
    entityDestinations: entityDestinations ?? readGenerated(GENERATED_ENTITY_DESTINATIONS_FILE),
    eventContracts: eventContracts ?? readGenerated(GENERATED_EVENT_CONTRACTS_FILE),
    types: { entities: _packEntityTypes(manifest), relKinds: _packRelationTypes(manifest), roles: _packRoles(manifest) },
    facades: {},
    manifest,
    format: PACK_SNAPSHOT_FORMAT,
    sdkVersion: sdkVersion(),
    ...(manifest.extensions?.help && { help: compileHelp(root, manifest) }),
  };
}

/**
 * Whether the app compiles this pack's frontend from its source, which its dev server does for every pack in the
 * checkout's own `packages/`. Any other pack is loaded from its bundle, one `apack pack dev` serves included: it stays
 * installed in the app when that session ends.
 */
function servedFromSource(root: string, feEntry: string): boolean {
  const checkout = checkoutFor(root);
  if (!checkout) return false;
  const packs = discoverDevPackFrontends(path.join(checkout, 'packages'), undefined, checkout);
  return packs.some((pack) => fs.realpathSync.native(pack.feEntry) === fs.realpathSync.native(feEntry));
}

/**
 * The frontend entry of a development build that has no bundle. The pack still declares a frontend, which is what tells
 * a window to load one, and a window that no dev server gives it to says what to run instead of finding no file.
 */
function writeFrontendStandIn(outputDir: string, packId: string): void {
  const problem = `This is a development build of ${packId}, whose frontend only npm run dev and apack pack dev serve. Run "apack pack build" for one the app can load.`;
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, path.basename(PACK_LAYOUT.feEntry)), `throw new Error(${JSON.stringify(problem)});\n`);
}

/** Up to five files by name, and how many more there are */
const named = (files: readonly string[]): string =>
  `${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}`;

const changedInputsProblem = (changed: readonly string[]): string =>
  `${named(changed)} changed during the build. Build again; a file something else keeps writing belongs in .apack/ or outside the pack`;

const untrackedReadsProblem = (files: readonly string[]): string =>
  `the pack uses ${named(files)}, which no build would notice a change to. Move it into src/, or link to it from there`;
