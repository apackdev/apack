// Unit tests for a pack without the app, on the pack's own @apackdev/sdk (registrations are the ones
// the pack's code sees): its data, views, commands and content against an in-memory EARS, and its systems, services and
// steps, run under the app's bus core with `startApp`. Nothing of it has to be built.
//
//   // tests/setup.ts (vitest setupFiles, after isolatedDataDir's)
//   import { setupPackTests } from '@apackdev/testing/harness';
//   import pack from '../pack.ts';
//   await setupPackTests({ pack });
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
  type FakeInference,
} from '@apackdev/sdk/testing';
import type { PackRegistryView } from '@apackdev/sdk/runtime';
import { _settingsAdmin, type SettingsAdmin } from '@apackdev/sdk/services';
import type { Pack } from '@apackdev/sdk/define';
import { bindPack, createPackRegistry, type LoadedPack } from '@apackdev/host/packs';
import { createApplicationSystem, createDeveloper, createOnboarding, createPacks, hostPack } from '@apackdev/host/features';
import { HOST_ENTITY_TYPES } from '@apackdev/host/app-state';
import { createSettingsStore, settingsDefinitionProblems } from '@apackdev/host/settings';
import { describePack, getSettingsCatalog, onPackCatalogChanged, type PackManifest } from '@apackdev/sdk/framework';
import { sendToRunningApps, setAppPacks, stopRunningApps } from './app.ts';
import { startShell as startShellFor, stopRunningShells, type StartShellOptions, type TestShell } from './shell.ts';
import { PACKAGES_BEHIND_KEY, PROJECT_ROOT_KEY } from './vitest-teardown.ts';
import { compileContent, describeImportedPack, type PackContent, type PackDescription } from '@apackdev/pack-build';
import { PACK_FILE } from '@apackdev/pack-format';
import { boundEars, type EarsClock } from '@apackdev/sdk/ears';
import { _getMediaPath, importCompiledContent, type ImportMode, type ImportResult } from '@apackdev/sdk/utils';

export { takeSystemErrors, addTestSecret };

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
const registry = createPackRegistry();
// The app's own features as the app registers them, so what a pack asks of them, follows or contributes to them (its
// settings, its content import) is tested through what serves it in the app
registry.registerPack(
  hostPack({
    application: createApplicationSystem(registry),
    developer: createDeveloper(registry),
    packs: createPacks(registry, { send: sendToRunningApps }),
  }),
);
setAppPacks(registry);

/** The folder with the pages that a pack ships, by the pack: that of its sources, since a test builds nothing */
const pages = new Map<string, string>();

/** The packs, with a test's mocks where their services are and the pages of their sources */
const runtimePacks: PackRegistryView = {
  ...registry,
  getRegisteredServices: () => ({ ...registry.getRegisteredServices(), ...Object.fromEntries(serviceMocks) }),
  documents: () => new Map([...registry.documents(), ...pages]),
};

/** The names that a pack stores its data under and the rules of each, as the test's database takes them */
function storedBy({ registration: { ears } }: LoadedPack) {
  return {
    entityTypes: Object.values(ears?.entities ?? {}),
    relationKinds: Object.values(ears?.relKinds ?? {}),
    roles: Object.values(ears?.roles ?? {}),
    rowRules: ears?.rowRules,
    rowDefaults: ears?.defaults,
    relationRules: ears?.relationRules,
    ranks: ears?.ranks,
  };
}

/** Registers a pack as the app does one that is installed. `packDir` has its `pack.ts`, and `documents` is from there */
function register(
  pack: Pack,
  { manifest, help, documents }: Pick<PackDescription, 'manifest' | 'help' | 'documents'>,
  packDir?: string,
): LoadedPack {
  const loaded = {
    manifest,
    registration: bindPack(manifest, pack),
    // Where the app would find what its build made: of what a test reaches, its workers alone
    ...(packDir && { dir: path.join(packDir, 'dist') }),
    ...(help && { help }),
  };
  registry.registerPack(loaded);
  if (packDir && documents) pages.set(manifest.id, path.join(packDir, documents));
  return loaded;
}

/**
 * Registers another pack beside the one under test, as the app has one that is installed. One that ships pages says in
 * which folder its `pack.ts` would be. Unregister it when the test is done.
 */
export function registerPack(pack: Pack, { packDir }: { packDir?: string } = {}): void {
  const { documents } = pack.definition;
  startTestRuntime(storedBy(register(pack, { manifest: describePack(pack, { version: '1.0.0' }), documents }, packDir)));
}

/** Takes a pack away that `registerPack` registered */
export function unregisterPack(packId: string): void {
  registry.unregisterPack(packId);
  pages.delete(packId);
}

/**
 * Replaces a service in `services` for the current test, restored after it: call it in the test or a
 * `beforeEach`, not `beforeAll`. Type it with what a script is given (`mockService<ScriptServices>('chat', { … })`); give
 * only the members the code under test uses. Code that imports a service's module instead of using `services` isn't
 * affected.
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

export interface PackTestOptions {
  /** The pack its `pack.ts` exports: `import pack from '../pack.ts'` */
  pack: Pack;
  /**
   * The folder of its `pack.ts`; defaults to the nearest one at or above the vitest project's root (`--root`, `test.root`, a
   * workspace project's dir), given by isolatedDataDir's globalSetup, else the working directory
   */
  packDir?: string;
  /** Clock for EARS timestamps, ids, recency queries and watches (matches `@apackdev/clock`'s `controller.clock`). */
  clock?: EarsClock;
}

/** The pack under test */
interface PackContext {
  readonly packDir: string;
  readonly manifest: PackManifest;
  readonly content: PackContent;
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

/** What isolatedDataDir's globalSetup provided under `key`, if it did */
function provided(key: string): string | undefined {
  const value = (inject as (key: string) => unknown)(key);
  return typeof value === 'string' ? value : undefined;
}

function findPackDir(from: string): string {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, PACK_FILE))) return dir;
    if (path.dirname(dir) === dir) throw new Error(`No ${PACK_FILE} in ${from} or above it; pass packDir to setupPackTests`);
  }
}

/**
 * Starts the in-memory runtime for the pack's tests: the entity types of the host and the pack; the pack
 * registered in the test file's registry; the database emptied before each test. Call it once, from a vitest setup file.
 */
export async function setupPackTests(options: PackTestOptions): Promise<void> {
  const behind = provided(PACKAGES_BEHIND_KEY);
  if (behind) throw new Error(behind);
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
  const packDir = options.packDir ?? findPackDir(provided(PROJECT_ROOT_KEY) ?? process.cwd());
  const described = describeImportedPack(packDir, options.pack);
  const { manifest, content } = described;
  const problems = settingsDefinitionProblems(manifest);
  if (problems.length > 0) throw new Error(`The settings of pack "${manifest.id}" can't be used: ${problems.join('; ')}`);
  context = { packDir, manifest, content };
  const stored = storedBy(register(options.pack, described, packDir));
  setAppPacks(registry, manifest.id);
  startTestRuntime({
    ...stored,
    // The host's entity types (AppState) too: the app's state lives in the database, as in the app
    entityTypes: [...HOST_ENTITY_TYPES, ...stored.entityTypes],
    packs: runtimePacks,
    serviceOverrides: serviceMocks,
    ...(options.clock && { clock: options.clock }),
    onboarding: createOnboarding(boundEars),
    // The app's own settings store, so a test writes and reads settings the way the app does rather than a fake
    settings: createSettingsStore({ ears: boundEars, catalog: getSettingsCatalog, onCatalogChanged: onPackCatalogChanged }),
  });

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
  return startShellFor(context.manifest, options, runtimePacks);
}

export interface ImportContentOptions {
  /** Content to write, by key; all of it by default */
  keys?: string[];
  /**
   * What becomes of rows that are there already, as "Import pack content" in Settings has it. Without it a row that was
   * written from the same content is left alone, and so is one that no content wrote
   */
  mode?: ImportMode;
}

/**
 * Compiles the pack's content entries and writes them into the in-memory database, through the registered content
 * writers. Returns each key's counts.
 */
export async function importContent(options: ImportContentOptions = {}): Promise<Record<string, ImportResult>> {
  if (!context) throw new Error('Call setupPackTests() from a vitest setup file before importContent()');
  const { packDir, content } = context;
  const { sources } = content;
  const keys = options.keys ?? Object.keys(sources);
  const unknown = keys.filter((key) => !(key in sources));
  if (unknown.length > 0) throw new Error(`The pack has no content ${unknown.join(', ')}`);

  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-content-'));
  try {
    await compileContent({
      packDir,
      outputDir,
      content: { ...content, sources: Object.fromEntries(keys.map((key) => [key, sources[key]])) },
    });
    // What wasn't compiled has no file, and its applier says that it did nothing
    const result = importCompiledContent({
      compiledDir: outputDir,
      mode: options.mode,
      // As in the app: whoever replaces wants the pack's rows, whatever was made of them
      force: options.mode === 'replace-on-collision',
    });
    return Object.fromEntries(keys.flatMap((key) => (result[key] ? [[key, result[key]]] : [])));
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
}
