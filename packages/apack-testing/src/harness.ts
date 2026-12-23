// Unit tests for a pack without the app, on the pack's own @apackdev/sdk (registrations are the ones
// the pack's code sees): its data, views, commands and content against an in-memory EARS, and its systems, services and
// steps, run under the app's bus core with `startApp`. A pack that is declared by an `apack.json` gives its
// `contentRuntime`, which is its data and content alone, and with its `registration` the rest.
//
//   // tests/setup.ts (vitest setupFiles, after isolatedDataDir's)
//   import { setupPackTests } from '@apackdev/testing/harness';
//   import pack from '../pack.ts';
//   await setupPackTests({ pack });
import { assertCheckoutPackagesFresh } from './checkout-freshness.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, inject, type RunnerTask, type RunnerTestCase } from 'vitest';
import {
  resetTestData as resetSdkTestData,
  startTestRuntime,
  takeSystemErrors,
  addTestSecret,
  fakeInference,
  nativePackDeclarationFixture,
  type FakeInference,
} from '@apackdev/sdk/testing';
import type { PackRegistryView } from '@apackdev/sdk/runtime';
import { _settingsAdmin, type SettingsAdmin } from '@apackdev/sdk/services';
import type { FeatureRef } from '@apackdev/sdk/ids';
import type { PackRegistration } from '@apackdev/sdk/framework';
import type { Pack } from '@apackdev/sdk/define';
import { createPackRegistry, readPackBuild, type PackOrigin } from '@apackdev/host/packs';
import {
  APPLICATION_SYSTEM_EVENTS,
  createApplicationSystem,
  createDeveloper,
  createOnboarding,
  createPacks,
  hostRegistration,
  hostDeclaration,
} from '@apackdev/host/features';
import { HOST_ENTITY_TYPES } from '@apackdev/host/app-state';
import { createSettingsStore } from '@apackdev/host/settings';
import { getSettingsCatalog, onPackCatalogChanged, type ContentRuntime } from '@apackdev/sdk/framework';
import { sendToRunningApps, setAppPacks, stopRunningApps } from './app.ts';
import { startShell as startShellFor, stopRunningShells, type StartShellOptions, type TestShell } from './shell.ts';
import { PROJECT_ROOT_KEY } from './vitest-teardown.ts';
import { compileFlowDSL, type FlowDSL } from '@apackdev/sdk/build';
import { compilePack, compileHelp } from '@apackdev/pack-build';
import { parseContentIndex, CONTENT_INDEX_FILE, PACK_FILE, type PackManifest, type PackSnapshot } from '@apackdev/pack-format';
import { declaredPack, definedPack, type PackUnderTest } from './pack-under-test.ts';
import { actionRepository, flowRepository, promptRepository } from '@apackdev/sdk/repositories';
import { boundEars, untypedQuery, type EarsClock } from '@apackdev/sdk/ears';
import { _getMediaPath, importCompiledContent, type ContentApplier, type ImportMode, type ImportResult } from '@apackdev/sdk/utils';

export { takeSystemErrors, addTestSecret, type ContentRuntime };

/**
 * Where the media a test's content wrote lands: the store itself, or one row's folder
 * (`media/<entityId>/<file>`). A pack's tests read and assert on it through this; the path itself is
 * the app's, and the data dir is this package's contract (`isolatedDataDir`).
 */
export function testMediaPath(entityId?: string): string {
  return entityId ? path.join(_getMediaPath(), entityId) : _getMediaPath();
}

/**
 * Empties what a test wrote: the in-memory database and the stored keys (the SDK's `resetTestData`),
 * and the media store with them, which is what a test between tests expects. The harness calls it
 * before each test; a test that re-applies mid-run calls it itself.
 */
export function resetTestData(): void {
  resetSdkTestData();
  fs.rmSync(testMediaPath(), { recursive: true, force: true });
}
export {
  startApp,
  type StartAppOptions,
  type TestApp,
  type TestSystem,
  type TestView,
  type Message,
  type SurfaceEvent,
  type FlowRun,
  type FlowRunStep,
  type RunFlowOptions,
} from './app.ts';
export { manualClock, type ManualClock } from '@apackdev/state/testing/core';
export type { Clock } from '@apackdev/state';

const serviceMocks = new Map<string, unknown>();
/**
 * Whether a test (with its beforeEach and afterEach hooks) is running, so mocks have a test to last for. Mocks,
 * the database and running apps are per file, not per test: the harness rejects concurrent tests.
 */
let inTest = false;

/** The test file's registered packs: the pack under test, and any other pack a test registers */
const registry = createPackRegistry({ nativeDeclarations: [hostDeclaration], serviceOverrides: serviceMocks });
// The app's own features as the app registers them, so what a pack asks of them, follows or contributes to them (its
// settings, its content import) is tested through what serves it in the app
registry.registerPack(
  hostRegistration({
    application: { machine: createApplicationSystem(registry), receives: APPLICATION_SYSTEM_EVENTS },
    developer: createDeveloper(registry),
    packs: createPacks(registry, { send: sendToRunningApps }),
  }),
);
setAppPacks(registry);

/**
 * The systems and surfaces the packs' manifests declare, when the harness registers content runtimes, which carry no
 * features: an action a test runs sends to them through `services.emitter`, which resolves against these
 */
const declaredRefs = { systems: new Set<string>(), surfaces: new Set<string>() };

/** Records the refs of the features `manifest` declares */
function declareFeatures(manifest: Pick<PackManifest, 'id' | 'features'>): void {
  for (const [id, feature] of Object.entries(manifest.features ?? {})) {
    if (feature.system) declaredRefs.systems.add(`${manifest.id}/${id}`);
    if (feature.surface) declaredRefs.surfaces.add(`${manifest.id}/${id}`);
  }
}

/** Where the pages are that each pack a test registers ships, or nothing for one that ships none */
const documentsOf = new Map<string, string | undefined>();

/** The runtime also recognizes declared refs before their actors start, and finds a test's mocks where the packs' services are. */
const runtimePacks: PackRegistryView = {
  ...registry,
  documents: () => new Map([...registry.documents(), ...documentsOf]),
  getRegisteredServices: () => ({ ...registry.getRegisteredServices(), ...Object.fromEntries(serviceMocks) }),
  systemIds: () => [...new Set([...registry.systemIds(), ...declaredRefs.systems])] as FeatureRef[],
  surfaceIds: () => [...new Set([...registry.surfaceIds(), ...declaredRefs.surfaces])] as FeatureRef[],
};

/**
 * Registers another pack in the test file's registry, as the app registers an installed one: its commands, feature
 * settings, appliers, services and the rest are what the pack under test then reads. `documents` is the folder with the pages
 * it ships. Unregister it when the test is done.
 */
export function registerPack(registration: PackRegistration, { documents }: { documents?: string } = {}): void {
  const declaration = nativePackDeclarationFixture(registration);
  const before = registry.catalog.getSnapshot().native;
  registry.catalog.setNative([...before.filter((pack) => pack.id !== declaration.id), declaration]);
  try {
    registry.registerPack(registration);
  } catch (error) {
    registry.catalog.setNative(before);
    throw error;
  }
  documentsOf.set(registration.id, documents);
}

/** Unregisters a pack `registerPack` registered */
export function unregisterPack(packId: string): void {
  registry.unregisterPack(packId);
  documentsOf.delete(packId);
  registry.catalog.setNative(registry.catalog.getSnapshot().native.filter((pack) => pack.id !== packId));
}

/**
 * Replaces a service in `services` for the current test, restored after it: call it in the test or a
 * `beforeEach`, not `beforeAll`. Type it with the pack's services (`mockService<Services>('prompt',
 * { usePrompt: … })`); give only the members the code under test uses. Code that imports a
 * service module directly instead of using `services` isn't affected.
 */
export function mockService<S extends object = Record<string, object>, K extends keyof S & string = keyof S & string>(
  name: K,
  implementation: Partial<S[K]>,
): void {
  if (!inTest) {
    throw new Error(
      `mockService('${name}') ran outside a test: a mock lasts for the test it's made in, so make it in the test or a beforeEach`,
    );
  }
  serviceMocks.set(name, implementation);
}

/** Host administration for fixture setup and assertions; pack code uses its generated settings service. */
export function getTestSettings(): SettingsAdmin {
  if (!inTest) throw new Error('getTestSettings() requires an active harness test');
  return _settingsAdmin();
}

/**
 * Mocks `services.inference` for the current test with a `fakeInference` whose language model answers `reply` and
 * whose other models answer `replies`; returns it, so the test can assert its `calls`.
 */
export function mockInference(...args: Parameters<typeof fakeInference>): FakeInference {
  const inference = fakeInference(...args);
  mockService('inference', inference);
  return inference;
}

/** What the tests of a pack that is declared by an `apack.json` import of its generated modules */
export interface DeclaredPack {
  /** The pack's own content runtime: `import { contentRuntime } from '#generated/content-runtime'` */
  contentRuntime: ContentRuntime;
  /**
   * The pack's runtime registration, `import { registration } from '#generated/pack-entry'`: registers
   * its systems, services, steps and designations, for `startApp`.
   */
  registration?: PackRegistration;
  /**
   * Without `registration`, the pack's appliers, `import { appliers } from '#generated/appliers'`, which `importContent` runs
   * (a registration carries its own)
   */
  appliers?: ContentApplier[];
}

export type PackTestOptions = (
  | {
      /** The pack its `pack.ts` exports: `import pack from '../pack.ts'` */
      pack: Pack;
    }
  | DeclaredPack
) & {
  /**
   * The pack root (with `pack.ts` or `apack.json`); defaults to the nearest one at or above the vitest project's root
   * (`--root`, `test.root`, a workspace project's dir), given by isolatedDataDir's globalSetup, else the working directory
   */
  packDir?: string;
  /** Clock for EARS timestamps, ids, recency queries and watches (matches `@apackdev/clock`'s `controller.clock`). */
  clock?: EarsClock;
};

interface PackContext extends Pick<PackUnderTest, 'manifest' | 'declarationRevision' | 'content'> {
  packDir: string;
  entityDestinations?: PackSnapshot['entityDestinations'];
}

let context: PackContext | undefined;

const runs = (task: RunnerTask): boolean =>
  task.mode !== 'skip' && task.mode !== 'todo' && (task.type !== 'suite' || task.tasks.some(runs));
const contains = (task: RunnerTask, test: Readonly<RunnerTestCase>): boolean =>
  task === test || (task.type === 'suite' && task.tasks.some((child) => contains(child, test)));

/**
 * Whether another test in the file can run while `test` does: vitest runs a suite's consecutive concurrent children
 * together, so `test`, or a suite holding it, is concurrent next to a sibling that runs tests too
 */
function runsAlongsideAnother(test: Readonly<RunnerTestCase>): boolean {
  const search = (suite: RunnerTask): boolean => {
    if (suite.type !== 'suite') return false;
    const holder = suite.tasks.find((child) => contains(child, test));
    if (!holder) return false;
    if (holder.concurrent === true) {
      const index = suite.tasks.indexOf(holder);
      let start = index;
      while (start > 0 && suite.tasks[start - 1].concurrent === true) start--;
      let end = index;
      while (end < suite.tasks.length - 1 && suite.tasks[end + 1].concurrent === true) end++;
      if (suite.tasks.slice(start, end + 1).some((child) => child !== holder && runs(child))) return true;
    }
    return search(holder);
  };
  return search(test.file);
}

/** The vitest project's root, when isolatedDataDir's globalSetup provided it */
function projectRoot(): string | undefined {
  const root = (inject as (key: string) => unknown)(PROJECT_ROOT_KEY);
  return typeof root === 'string' ? root : undefined;
}

function findPackDir(from: string): string {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if ([PACK_FILE, 'apack.json'].some((file) => fs.existsSync(path.join(dir, file)))) return dir;
    if (path.dirname(dir) === dir) throw new Error(`No ${PACK_FILE} in ${from} or above it; pass packDir to setupPackTests`);
  }
}

/** Where a pack came from, as the app records it */
function originOf({ manifest, dir, documents, declarationRevision, eventContracts }: PackUnderTest): PackOrigin {
  // `shipped` is about the app having installed this copy, which a test app never did — and nothing a pack's
  // own tests exercise reads it
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    declarationRevision,
    dir,
    ...(documents && { documents }),
    manifest,
    ...(eventContracts && { eventContracts }),
  };
}

/**
 * Starts the in-memory runtime for the pack's tests: the entity types of the SDK, the host and the pack; the pack
 * registered in the test file's registry; the database emptied before each test. Call it once, from a vitest setup file.
 */
export async function setupPackTests(options: PackTestOptions): Promise<void> {
  // From a checkout, this bundle is built on demand: refuse to test yesterday's packages silently
  assertCheckoutPackagesFresh();
  if (context) {
    throw new Error(
      "setupPackTests() already ran in this process. Call it once, from a vitest setup file, and keep vitest's "
        + '`isolate` on (the default): the harness keeps one registry, database and set of mocks per test file, '
        + 'so test files sharing a module instance (`isolate: false`) would register the same packs twice',
    );
  }
  if (!process.env.APACK_USER_DATA_DIR) {
    throw new Error('APACK_USER_DATA_DIR is unset: use isolatedDataDir() from @apackdev/testing/vitest in vitest.config.ts');
  }
  const packDir = options.packDir ?? findPackDir(projectRoot() ?? process.cwd());
  const tested = 'pack' in options ? definedPack(packDir, options.pack) : declaredPack(packDir, options);
  const { manifest, declarationRevision, registration, eventContracts } = tested;
  registry.catalog.setSources([
    {
      manifest,
      dir: tested.dir,
      declarationRevision,
      ...(eventContracts && { eventContracts }),
      ...(manifest.extensions?.help && { help: compileHelp(packDir, manifest) }),
    },
  ]);

  startTestRuntime({
    // The host's entity types (AppState) too: the app's state lives in the database, as in the app
    entityTypes: [...HOST_ENTITY_TYPES],
    packs: runtimePacks,
    serviceOverrides: serviceMocks,
    ...(options.clock && { clock: options.clock }),
    onboarding: createOnboarding(boundEars),
    // The app's own settings store, so a test writes and reads settings the way the app does rather than a fake
    settings: createSettingsStore({ ears: boundEars, catalog: getSettingsCatalog, onCatalogChanged: onPackCatalogChanged }),
  });
  const ears = registration ? registration.ears : 'contentRuntime' in options ? options.contentRuntime : undefined;
  startTestRuntime({
    entityTypes: Object.values(ears?.entities ?? {}),
    relationKinds: Object.values(ears?.relKinds ?? {}),
    roles: Object.values(ears?.roles ?? {}),
    rowRules: ears?.rowRules,
    rowDefaults: registration?.ears?.defaults,
    relationRules: ears?.relationRules,
    ranks: ears?.ranks,
  });
  if (registration) registry.registerPack(registration, originOf(tested));
  else if ('contentRuntime' in options) {
    registry.registerContentRuntime(options.contentRuntime, originOf(tested), options.appliers);
    declareFeatures(manifest);
  }
  setAppPacks(registry, manifest.id);

  const { content, entityDestinations } = tested;
  context = { packDir, manifest, declarationRevision, content, entityDestinations };
  beforeEach(({ task }) => {
    if (task.concurrent && runsAlongsideAnother(task)) {
      throw new Error(
        `"${task.name}" runs concurrently: harness tests share one database, service mocks and apps per file, so run them sequentially (no .concurrent or sequence.concurrent)`,
      );
    }
    inTest = true;
    resetTestData();
  });
  afterEach(async () => {
    inTest = false;
    // Every cleanup runs, whichever fails
    const failures: unknown[] = [];
    for (const stop of [stopRunningShells, stopRunningApps]) {
      try {
        await stop();
      } catch (error) {
        failures.push(error);
      }
    }
    serviceMocks.clear();
    const errors = takeSystemErrors();
    if (errors.length > 0) {
      const described = errors.map((e) => `${e.source ?? 'unknown'}: ${e.message}`);
      failures.push(new Error(`Systems reported errors the test didn't take (takeSystemErrors()):\n  ${described.join('\n  ')}`));
    }
    if (failures.length > 0) throw failures.length === 1 ? failures[0] : new AggregateError(failures, 'Cleaning up after the test failed');
  });
}

export type { StartShellOptions, TestShell, TestSurface } from './shell.ts';

/**
 * Starts the app shell, the host's own, with `options.surfaces` registered as this pack's, and binds the frontend host
 * to it: `openSurface`, `untypedOpenSurface` and `useShell()` reach it, and a test app's systems (`startApp`) and the
 * surfaces reach each other over the harness's bus. It stops after the test.
 */
export async function startShell(options: StartShellOptions): Promise<TestShell> {
  if (!context) throw new Error('startShell() runs in a test: call setupPackTests() from a vitest setup file first');
  if (!context.entityDestinations) {
    const { snapshot } = readPackBuild(path.join(context.packDir, 'dist'));
    if (snapshot.declarationRevision !== context.declarationRevision) {
      throw new Error('The built declarations differ from the test pack manifest. Run `apack pack build` before starting a shell.');
    }
    context.entityDestinations = snapshot.entityDestinations;
  }
  return startShellFor(context.manifest.id, options, runtimePacks, context.entityDestinations);
}

export interface ImportContentOptions {
  /** Content entries to write; defaults to every entry naming a format without a pack applier (actions and flows need the app) */
  keys?: string[];
  mode?: ImportMode;
}

/**
 * Compiles the pack's content entries and writes them into the in-memory database, through the registered content
 * writers. Returns each key's counts.
 */
export async function importContent(options: ImportContentOptions = {}): Promise<Record<string, ImportResult>> {
  if (!context) throw new Error('Call setupPackTests() from a vitest setup file before importContent()');
  const {
    packDir,
    content: { name, sources: resolved },
  } = context;
  const keys =
    options.keys
    ?? Object.entries(resolved)
      .filter(([, source]) => source.kind === 'format' && !source.applier)
      .map(([key]) => key);
  const unknown = keys.filter((key) => !(key in resolved));
  if (unknown.length > 0) throw new Error(`The pack has no content ${unknown.join(', ')}`);

  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-content-'));
  const { register, tsImport } = await import('tsx/esm/api');
  // The SDK's own compilers import TypeScript sources (flows, actions) that use the pack's #generated imports
  const unregister = register();
  try {
    await compilePack({
      packDir,
      outputDir,
      packConfig: { name, sources: Object.fromEntries(keys.map((key) => [key, resolved[key]])) },
      // Flows validate against the registered steps
      definitions: { steps: registry.steps(), artifacts: registry.artifacts(), blocks: registry.blocks() },
      importModule: (file) => tsImport(file, import.meta.url) as Promise<Record<string, unknown>>,
      log: () => {},
    });
    // Registered appliers whose key wasn't compiled find no content file and skip
    const index = parseContentIndex(JSON.parse(fs.readFileSync(path.join(outputDir, CONTENT_INDEX_FILE), 'utf-8')));
    const written = new Set(index.entries.filter((entry) => entry.written).map((entry) => entry.key));
    const result = importCompiledContent({ compiledDir: outputDir, mode: options.mode });
    return Object.fromEntries(Object.entries(result).filter(([key]) => written.has(key)));
  } finally {
    await unregister();
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
}

/**
 * Compiles flow DSL and imports it as the flow applier does (the SDK's flow repository): steps name actions and
 * prompts and flows already in the database, and a flow marked `root: true` is the root flow the brain runs when the app starts.
 * Import before `startApp`. In the app, other flows run as subflows the root flow spawns:
 *
 *   importFlows({ 'Root Flow': { root: true, tracks: [entry([subflow('Memo Flow')], [keepAlive()])] } });
 */
export function importFlows(dsl: FlowDSL): void {
  const byLabel = (rows: Array<{ id: string; label?: string }>) => new Map(rows.map((row) => [String(row.label), row.id]));
  const flows = byLabel(untypedQuery('Flow').pickAll() as Array<{ id: string; label?: string }>);
  flowRepository.importFromDSL(
    compileFlowDSL(dsl, { actions: byLabel(actionRepository.all()), prompts: byLabel(promptRepository.all()), flows }),
  );
}
