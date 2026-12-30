// The runtime a pack's unit tests run against: the data on a database in a temporary directory, without the app.
// @apackdev/tools/testing's harness drives it; it lives in the SDK so tests share the pack's SDK instance, whose data and
// lookups the pack's code reads, instead of a copy.
import { createEarsEngine } from '@elmdb/ears';
import { createTemporaryDatabases } from '@elmdb/ears/database';
import { _createEars, _factsOf, type EarsOptions, type OpenEars } from '../ears/create-ears.ts';
import { _bindEars, type CallCounting, type EarsClock, type RelationRules, type RowRules } from '../ears/index.ts';
import { _engineSchema, type DataRules } from '../ears/row-rules.ts';
// oxlint-disable-next-line apack/reserved -- a test runtime has a database of its own, and so a cursor
import { _installProjections, type ProjectionRunner } from '../runtime/projections.ts';
import type { PackRegistryView } from '../runtime/packs-view.ts';
import { _isHostBound } from '../runtime/host-runtime.ts';
import { bindTestRuntime, resetTestHostState } from './host.ts';
import type { OnboardingService } from '../services/onboarding.ts';
import type { SettingsAdmin } from '../services/settings.ts';

export { testRootEvents, testRunHistory, takeSystemErrors, addTestSecret } from './host.ts';
export { _openTestRunHistory } from './run-history.ts';
export { testPacks, type TestPacks } from './packs.ts';
export {
  fakeInference,
  type FakeInference,
  type FakeInferenceCall,
  type FakeInferenceReplies,
  type FakeInferenceReply,
  type FakeTextCall,
} from './fake-inference.ts';
// A pack's own tests bind a frontend host for the file and forget it again; bindFeHost is the renderer's,
// bound once at boot, and its unbind is host-only
export { startFeTestRuntime, stopFeTestRuntime, type FeTestRuntimeOptions } from './fe-runtime.ts';
export { fakeDrafts } from './fake-drafts.ts';
export { fakeSettings, type FakeSettings, type FakeSettingsUpdate } from './fake-settings.ts';
export { fakePrompts, type FakePrompts } from './prompts.ts';

/** What `startTestRuntime` starts the test app with */
export interface TestRuntimeStartOptions {
  /** Entity types; later calls add theirs */
  entityTypes?: readonly string[];
  /** Relation kinds; later calls add theirs */
  relationKinds?: readonly string[];
  /** What the rows of an entity type are held to, named in `entityTypes` or here alone; later calls add theirs */
  rowRules?: Readonly<Record<string, RowRules>>;
  /** What a new row of an entity type starts with where it doesn't say; later calls add theirs */
  rowDefaults?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** What the links of a relation kind are held to, named in `relationKinds` or here alone; later calls add theirs */
  relationRules?: Readonly<Record<string, RelationRules>>;
  /**
   * The registered packs the SDK's lookups read (the harness passes the registry it creates), under `testPacks`, which
   * tests fill directly; none by default. First call only
   */
  packs?: PackRegistryView;
  /** What `getAppVersion()` returns; `0.0.0-test` by default. First call only */
  appVersion?: string;
  /**
   * Where `onboarding.isComplete` and `complete` keep their state (the harness passes the host's app state);
   * in memory by default. First call only
   */
  onboarding?: OnboardingService;
  /**
   * Backs `services.settings` (the harness passes the host's settings store, so a test writes settings the way the
   * app does); without one, reading or writing settings says to run on the harness. First call only
   */
  settings?: SettingsAdmin;
  /** Per-test replacements for native host ports, read from this runtime's map. First call only. */
  serviceOverrides?: ReadonlyMap<string, unknown>;
  /**
   * Clock for the times and ids of rows and for watches (structurally matches `@apackdev/clock`'s `controller.clock` and
   * `@apackdev/orderings`'s `schedule.clock`). First call only.
   */
  clock?: EarsClock;
}

const entityTypes = new Set<string>();
const relationKinds = new Set<string>();
const rowRules = new Map<string, RowRules>();
const rowDefaults = new Map<string, Readonly<Record<string, unknown>>>();
const relationRules = new Map<string, RelationRules>();
let started: Pick<TestRuntimeStartOptions, 'packs' | 'appVersion' | 'onboarding' | 'settings' | 'serviceOverrides' | 'clock'> | undefined;
let open: OpenEars | undefined;
let disposeDatabase: (() => void) | undefined;
let projections: ProjectionRunner | undefined;
/** The process's test databases, each removed when it is replaced or the process exits */
const databases = createTemporaryDatabases();

/** Every name, with its rules where it has some */
const withRules = <T extends object>(names: Iterable<string>, rules: Readonly<Record<string, T>>): Record<string, T | object> => ({
  ...Object.fromEntries([...names].map((name) => [name, {}])),
  ...rules,
});
/** What the test runtime's data is made of */
const testRules = (): DataRules => ({
  entities: withRules(entityTypes, Object.fromEntries(rowRules)),
  relations: withRules(relationKinds, Object.fromEntries(relationRules)),
});

/** A new database in a temporary directory of its own, held to `rules`, with the app's data in it */
function openTemporary(
  rules: DataRules,
  { clock, ...options }: Omit<EarsOptions, 'engine' | 'clock'> & { clock?: EarsClock },
): OpenEars & { dispose(): void } {
  const { database, dispose } = databases.open({ schema: _engineSchema(rules) });
  // No other process writes to it, and listening for one costs a commit that follows another at once some milliseconds
  const engine = createEarsEngine({ database, crossProcessWake: false, ...(clock && { clock }) });
  return { engine, ears: _createEars({ engine, ...options, ...(clock && { clock }) }), dispose };
}

/** A new database holding the test runtime's names, and bound */
function installFreshData(): void {
  disposeDatabase?.();
  const { dispose, ...opened } = openTemporary(testRules(), {
    rows: { rulesOf: (type) => rowRules.get(type), defaultsOf: (type) => rowDefaults.get(type) },
    // What a read gives back is frozen: code that changes it, expecting the database to change, throws here rather than
    // silently not persisting in the app
    freeze: true,
    ...(started?.clock && { clock: started.clock }),
  });
  disposeDatabase = dispose;
  open = opened;
  projections = _installProjections(opened);
  _bindEars(opened.ears);
}

/**
 * @internal A new database in a temporary directory of its own, apart from the test runtime's: the entity types and
 * relation kinds given, each held only to the rules given. For specs that need data of their own
 */
export function _openTestDatabase({
  entityTypes: types = [],
  relationKinds: kinds = [],
  rowRules: rules = {},
  relationRules: links = {},
  clock,
  ...options
}: Pick<TestRuntimeStartOptions, 'entityTypes' | 'relationKinds' | 'rowRules' | 'relationRules' | 'clock'>
  & Partial<Omit<EarsOptions, 'engine' | 'clock'>> = {}): OpenEars & { dispose(): void } {
  const all: DataRules = { entities: withRules(types, rules), relations: withRules(kinds, links) };
  return openTemporary(all, { rows: _factsOf(all), ...(clock && { clock }), ...options });
}

/** Brings the test runtime's projections up to what changed since each last read, as the app does after another process commits */
export function catchUpTestProjections(): Promise<void> {
  if (!projections) throw new Error('catchUpTestProjections() needs startTestRuntime() first');
  return projections.catchUp();
}

/** Whether a write outside a unit is refused (`WROTE_OUTSIDE_A_STEP`), as the app refuses one; answers whether it was */
export function setTestWriteUnitEnforcement(enforced: boolean): boolean {
  return _testData().ears.requireUnits(enforced);
}

/** @internal The test runtime's data, and the engine under it; throws before `startTestRuntime` */
export function _testData(): OpenEars {
  if (!open) throw new Error('No test data: call startTestRuntime() from @apackdev/sdk/testing first');
  return open;
}

/**
 * Starts the test runtime: data on a database in a temporary directory, removed as the process exits, that takes the
 * names in `entityTypes` and `relationKinds`. Binds a test app (`bindHost`):
 * `testRootEvents` as its bus (so `broadcast`, `tell`, `ask` and log events go there; its log events are printed and its
 * SYSTEM_ERROR events recorded for `takeSystemErrors`), `testPacks` over `packs`, `appVersion`, an `appData` that resets the
 * database and keeps onboarding in `onboarding`, a run history in memory over it, `secrets` in memory, and an `inference`
 * that fails until a test mocks it. Safe to call again; entity types accumulate, and `packs`, `appVersion` and `onboarding`
 * must be given on the first call.
 */
export function startTestRuntime(options: TestRuntimeStartOptions = {}): void {
  for (const type of options.entityTypes ?? []) entityTypes.add(type);
  for (const kind of options.relationKinds ?? []) relationKinds.add(kind);
  for (const [type, rules] of Object.entries(options.rowRules ?? {})) rowRules.set(type, rules);
  for (const [type, defaults] of Object.entries(options.rowDefaults ?? {})) rowDefaults.set(type, defaults);
  for (const [kind, rules] of Object.entries(options.relationRules ?? {})) relationRules.set(kind, rules);
  if (started) {
    // The names added since are held to as the app holds them
    open?.engine.admin.setSchema(_engineSchema(testRules()));
    for (const key of ['packs', 'appVersion', 'onboarding', 'serviceOverrides', 'clock'] as const) {
      if (options[key] !== undefined && options[key] !== started[key]) {
        throw new Error(`startTestRuntime already bound the test app without this ${key}: pass ${key} on its first call`);
      }
    }
    // Still bound: nothing to start. Unbound since (a test unbound the host): bound again, as first started
    if (_isHostBound()) return;
  } else {
    started = {
      packs: options.packs,
      appVersion: options.appVersion,
      onboarding: options.onboarding,
      settings: options.settings,
      serviceOverrides: options.serviceOverrides,
      clock: options.clock,
    };
  }
  installFreshData();
  bindTestRuntime({ ears: () => _testData().ears, resetData: resetTestData, ...started });
}

/**
 * Replaces the database with a fresh one, and empties the stored keys and the onboarding state. What is
 * registered stays
 */
export function resetTestData(): void {
  installFreshData();
  resetTestHostState();
}

/**
 * Counts what is asked of the test database, as a development app counts its own: what a spec asserts a read costs. The
 * data that `resetTestData` opens counts from nothing
 */
export function testCalls(): CallCounting {
  return _testData().ears.calls;
}

/** The subject a check asserted over, confirmed to be there — see its own doc comment for the rule */
export { population } from './population.ts';

// A condition awaited rather than slept on, bounded by the progress guard instead of a clock. The one waiter
// a pack's tests can reach: the rest of `./waiting.ts` is the app's own and stays unpublished.
export { settles } from './waiting.ts';
