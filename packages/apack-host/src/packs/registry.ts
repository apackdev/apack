/**
 * Pack Registration
 *
 * The registered packs, as an instance: the app's composition root, the test harness and the CLI each create one.
 * It holds what packs contributed and the only writes to it (register, unregister), and implements the read-only
 * view the SDK's lookups read once it's bound (`HostRuntime.packs`). What a registration is checked against before
 * any of it is kept is `admission.ts` and `collisions.ts`.
 */
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import * as path from 'node:path';
import { _packServiceSelection, PACK_LAYOUT, type MigrationLine, type PackManifest } from '@apackdev/pack-format';
import {
  _packDeclarationProblem,
  type ContentRuntime,
  type NativePackDeclaration,
  type PackEARS,
  type PackEventContracts,
  type PackLifecycleHooks,
  type PackMigration,
  type PackRegistration,
  type PackSystemLogic,
  type ReferenceDeclarations,
  type SurfaceDeclaration,
} from '@apackdev/sdk/framework';
import { HOST_SYSTEM_EVENT_TYPES } from '@apackdev/sdk/events';
import { HOST_PACK_ID, type FeatureRef } from '@apackdev/sdk/ids';
import type { PackRegistryView } from '@apackdev/sdk/runtime';
import { scriptServices } from '@apackdev/sdk/services';
import type { ContentApplier, ContentOffer } from '@apackdev/sdk/utils';
import { appSettingsDefinition } from '../features/settings/be/app-definition.ts';
import type { AppMigrationTarget, PackMigrationTarget } from '../migrations/index.ts';
import { checkAdmission } from './admission.ts';
import { readAppPackSources } from './app-sources.ts';
import { createShutdownHooks, type ShutdownHook } from './backend-extensions.ts';
import { captureData } from './captured-data.ts';
import { createContributionCatalog, type ContributionCatalog, type PackCatalogProblem, type PackCatalogSource } from './catalog.ts';
import { checkEARS, checkProjections, checkProvided } from './collisions.ts';
import { admitContributions, buildContributionTables, type AdmittedPackContributions } from './contributions.ts';
import { backendBindingProblem, contentBindingProblem } from './declaration-binding.ts';
import { packContentOrder, readInstalledPackBuilds, type InstalledPackBuild } from './discovery.ts';
import { checkFeatureIds } from './feature-ids.ts';
import { disabledPackIds } from './installed.ts';
import { createOperationClaims, type PackOperationClaim } from './operation-claims.ts';
import { createRegisteredEars } from './registered-ears.ts';
import type { PackContentTarget } from './runtime/apply.ts';
import { createPackServiceBinding } from './service-binding.ts';
import { assertPackServiceRequirements, packServiceDeclaration, type PackServiceOwner } from './service-requirements.ts';
import { captureStepBinding } from './step-bindings.ts';

export type { PackRegistration, PackLifecycleHooks, PackEARS, PackMigration };

/** What the app lists of a pack's feature (Settings shows it with the pack) */
export interface PackFeatureSummary {
  id: string;
  description: string;
  designation?: string;
  hasSystem: boolean;
  surface?: SurfaceDeclaration;
  references?: ReferenceDeclarations;
  services: readonly string[];
}

export interface PackExtensions {
  systems: string[];
  services: string[];
  steps: string[];
  artifacts: string[];
  blocks: string[];
  relKinds: Record<string, string>;
  roles: Record<string, string>;
  migrationCount: number;
  lifecycleHooks: string[];
  features: PackFeatureSummary[];
}

/** An available app default; neither an installed build nor an active owner. */
export interface AppPackSourceSummary {
  id: string;
  name: string;
  version: string;
  sourceRevision: string;
}

export interface InstalledPackSummary extends PackExtensions {
  id: string;
  name: string;
  /** Absent when this installed build has no accepted declarations. */
  version?: string;
  enabled: boolean;
  /** Installation ownership determines automatic updates; advertisement never grants privileges. */
  updatesWith: 'app' | 'user';
  entityCount: number;
  /** Whether the pack has frontend code: its `runtime/fe.js` */
  hasFrontend: boolean;
  hostVersion?: string;
  description?: string;
  entities: Record<string, string>;
  relKinds: Record<string, string>;
  roles: Record<string, string>;
  permissions: string[];
  dir?: string;
  installedAt?: string;
  installedFrom?: string;
  availableVersion?: string;
  /** A selected app-managed source update; independent of remote release checks. */
  appUpdate?: AppPackSourceSummary;
  appSourceProblem?: string;
  /** Why the last update check couldn't finish or confirm compatibility */
  updateCheckError?: string;
  /** Why this installed pack isn't running although it is enabled: the app skipped it or failed to load it */
  loadProblem?: string;
  /** Direct named dependencies the current profile cannot supply. */
  dependencyProblems: string[];
  /**
   * The decisions the last apply left the user about this pack's content, in the order the view draws them.
   *
   * It is derived from the pack's `AppliedContent` on every list rather than kept anywhere else, so the
   * answer is whatever the record holds now: a pack applied between two lists simply lists differently.
   */
  contentOffers: PackContentOffer[];
  /**
   * The items the user kept their own version of, which is where "reset to factory" is offered.
   *
   * It is the items carrying a `dismissed` hash, so it is **the ones we know about** rather than every item
   * the user has ever edited: an edit under a `theirs` entry is recorded nowhere, by design, and an unresolved offer
   * is in `contentOffers` instead. Restoring one is the same call as taking an offered version — one item,
   * written over — differing only in what prompted it.
   */
  contentKept: Array<{ key: string; label: string }>;
}

/**
 * One decision about one content item, as Settings draws it: what the item is, which parts moved, and
 * which kind of decision it is (`ContentOffer`).
 *
 * `label` is the item rendered from its own key (`describeContentKey`), because the key already holds the
 * entity type and the identity that names it — nothing has to be stored beside it to say what an item is.
 */
export interface PackContentOffer extends ContentOffer {
  /** The content key, which is what resolving it names */
  key: string;
  label: string;
}

/** What a surface's sends are checked against: the event types it receives */
export type SurfaceEventTypes = Set<string>;

/**
 * Where the app found a pack, and what the pack says it is. The registration says what a pack contributes;
 * this says where it came from, which only the app knows — `apack.json` is not something a pack's own
 * generated registration can see, and a built-in pack has no install directory of its own to report.
 *
 * It is a second argument to `registerPack` rather than a field on `PackRegistration` because that type is
 * the pack contract: codegen writes it into every pack.
 */
export interface PackOrigin {
  id: string;
  /** The declarations validated for this active runtime, retained across filesystem changes. */
  declarationRevision: string;
  /** Verified installed file identity; absent only for native registrations supplied by the host. */
  buildRevision?: string;
  /** File membership/checksums admitted with this runtime, never reconstructed from changed disk bytes. */
  buildFiles?: Readonly<Record<string, string>>;
  eventContracts?: Readonly<PackEventContracts>;
  name: string;
  version: string;
  /** Where the pack's files are: `packs/<id>`, for every pack */
  dir: string;
  /** Where the pages it ships are, for a pack that ships any */
  documents?: string;
  /** The pack's `apack.json`, which its loader read to find the pack at all */
  manifest?: PackManifest;
}

/** Runtime coordinators retain incumbent bindings until their actors finish stopping. */
export interface PackReplacementOptions {
  retireBinding(dispose: () => string[]): void;
}

/** The registered packs, the host's own (`hostRegistration`) among them, and their shutdown hooks */
export interface PackRegistry extends PackRegistryView {
  readonly catalog: ContributionCatalog;
  refreshCatalog(packsDir?: string, disabled?: ReadonlySet<string>): InstalledPackBuild[];
  /** Registers a pack; throws on a collision, registering none of it */
  registerPack(pack: PackRegistration, origin?: PackOrigin): void;
  /** Replace an accepted runtime atomically; returns retirement errors after a successful commit. */
  replacePack(pack: PackRegistration, origin?: PackOrigin, options?: PackReplacementOptions): string[];
  /** Bind data operations without activating backend systems or services. */
  registerContentRuntime(runtime: ContentRuntime, origin: PackOrigin, appliers?: ContentApplier[]): void;
  unregisterPack(packId: string): void;
  /**
   * Hears a pack registering, being replaced or unregistering, once the change has committed: what its code is now
   * is what `getPackRegistration` answers by then. Returns the unsubscribe.
   */
  onRegistrationChanged(listener: (packId: string) => void): () => void;
  /**
   * Notes why an installed pack isn't running: the loader skipped it, or its registration was refused. The Packs
   * view shows it in place of the pack's enabled state. Cleared when the pack registers or is torn down.
   */
  recordLoadProblem(packId: string, problem: string): void;
  /** Why an installed pack failed to load, while it hasn't since registered or been torn down */
  loadProblem(packId: string): string | undefined;
  clearLoadProblem(packId: string): void;
  /**
   * Claims a pack id, or an install's source, for one operation: install, update, restore, uninstall, enable
   * or disable, reload, or a development install. Returns null when another operation holds it, so the copy of a
   * pack's files and the load of its runtime never overlap. Dispose or call `release()` on the returned handle.
   */
  claimPackOperation(key: string): PackOperationClaim | null;
  /**
   * Claims every pack at once, for replacing the app's data (a reset or a backup import). Returns null while any
   * operation holds a pack; while held, `claimPackOperation` refuses every key.
   */
  claimAllPackOperations(): PackOperationClaim | null;
  /** Host systems and every registered pack's that the bus runs, by id: all but the early ones */
  getRegisteredSystems(): Map<string, PackSystemLogic>;
  /** The refs of a registered pack's systems, `<packId>/<featureId>` */
  getRegisteredPackSystemIds(packId: string): string[];
  /**
   * Each registered system's id → the incoming event types it accepts (`*` accepts any). Cached until a
   * pack or host system registers or a pack unregisters.
   */
  getEventValidationMap(): Map<string, Set<string>>;
  /**
   * The failure kinds system `ref` declares for its ask `type`, or nothing where `type` is no ask it declares: what
   * tells the bus an ask from an event, so it can answer one nothing took.
   */
  askKinds(ref: string, type: string): readonly string[] | undefined;
  /**
   * Each surface's id → the event types it receives, the outgoing counterpart of `getEventValidationMap`.
   * A pack declares its own surfaces' (`surface.receives`, generated from its systems' outgoing unions) and the
   * host declares its own. A surface absent from the map is one no registered pack owns. Cached on the same
   * terms as the incoming map.
   */
  getSurfaceEventValidationMap(): Map<string, SurfaceEventTypes>;
  /** The SDK's entity types, the host's and the registered packs' */
  getRegisteredEntityTypes(): ReadonlySet<string>;
  /** The SDK's relation kinds and the registered packs' */
  getRegisteredRelationKinds(): ReadonlySet<string>;
  /** The SDK's roles and the registered packs' */
  getRegisteredRoles(): ReadonlySet<string>;
  /** What an entity type's created row is held to, by its shape: the SDK's and the registered packs' */
  getRowRules(type: string): RowRules | undefined;
  /** What a new row of this type starts with, in the fields whoever creates it doesn't give */
  getRowDefaults(type: string): Readonly<Record<string, unknown>> | undefined;
  /** What a relation kind's edges are held to, as the SDK or the registered pack declaring it says; none when it declares no rule */
  getRelationRules(kind: string): RelationRules | undefined;
  /** The rank indexes the registered packs declare, by name */
  getRankIndexes(): Readonly<Record<string, RankDeclaration>>;
  /** Lifecycle hooks of the currently registered packs, each with its pack's id, in registration order. */
  getLifecycleHooks(): Array<PackLifecycleHooks & { packId: string }>;
  /** A registered pack's registration, as it was registered */
  getPackRegistration(packId: string): PackRegistration | null;
  /** Where a registered pack came from, or `null` for one registered without an origin (a test's) */
  packOrigin(packId: string): PackOrigin | null;
  /** Accepted installed runtime identity; replacement changes it even when build bytes do not. */
  getPackRuntime(packId: string): { origin: PackOrigin; registrationId: string } | null;
  /** The packs this app loaded, in registration order */
  loadedPacks(): PackOrigin[];
  /**
   * Admitted native and installed migrations on the requested version line. Pack-line results include
   * the owner's declared version; app-line migrations use the bound app version instead.
   * Dependency order is computed before filtering a caller subset. The app runner sorts globally by
   * target, so its execution order does not promise dependency ordering between packs.
   * Unversioned native owners can declare app-line migrations only. Installed origins without accepted
   * manifests cannot bind migrations or participate in targeting.
   */
  packMigrationTargets(line: 'app', packIds?: Iterable<string>): AppMigrationTarget[];
  packMigrationTargets(line: 'pack', packIds?: Iterable<string>): PackMigrationTarget[];
  packMigrationTargets(line: MigrationLine, packIds?: Iterable<string>): Array<AppMigrationTarget | PackMigrationTarget>;
  /**
   * Every registered pack as `applyPacks` takes it, in dependency order: where its content are and what it
   * depends on. With `packIds`, only those — activation and reload apply the one pack they handled.
   *
   * A pack the app ships is in here beside an installed one: one apply path, one freshness record, one
   * policy mechanism.
   */
  packContentTargets(packIds?: Iterable<string>): PackContentTarget[];
  /** Registers a hook run when the pack `key` stops, or, without a key, when the app exits */
  registerShutdownHook(hook: ShutdownHook, key?: string): void;
  /** Runs every registered shutdown hook, at once (the app exiting). Settles when those that returned a promise have ended */
  runShutdownHooks(): Promise<void>;
  /** Runs and removes a pack's shutdown hooks (the pack stopping), and settles in the same way */
  runShutdownHooksForKey(key: string): Promise<void>;
  /** Removes a pack's shutdown hooks without running them */
  removeShutdownHooksForKey(key: string): void;
}

export interface PackRegistryOptions {
  /** Native data is admitted before executable registration and survives runtime unload. */
  nativeDeclarations?: readonly NativePackDeclaration[];
  /**
   * The app's packs dir: the installed packs, running or not. A pack there that isn't registered (disabled, or one that
   * didn't load) keeps its settings, so its features count among the features with settings. None when omitted (a
   * build, a test).
   */
  installedPacksDir?: () => string;
  /** Available app defaults remain separate from installed/active contributions. */
  appPackSourcesDir?: () => string | undefined;
  /** Host-owned test doubles replace selected implementations, never declaration ownership or settings policy. */
  serviceOverrides?: ReadonlyMap<string, unknown>;
}

/** A new, empty registry */
export function createPackRegistry({
  installedPacksDir,
  appPackSourcesDir,
  serviceOverrides,
  nativeDeclarations = [],
}: PackRegistryOptions = {}): PackRegistry {
  let registrations = new Map<string, PackRegistration>();
  /** Where each registered pack came from. Same keys as `registrations`, so it comes and goes with them */
  let origins = new Map<string, PackOrigin>();
  /** Pack id → why it failed to load. Only for packs not in `registrations`: registering one removes its entry */
  const loadProblems = new Map<string, string>();
  let admitted = new Map<string, AdmittedPackContributions>();
  let tables = buildContributionTables(admitted.values());
  const bindings = new Map<string, ReturnType<typeof createPackServiceBinding>>();
  const catalog = createContributionCatalog(appSettingsDefinition);
  catalog.setNative(nativeDeclarations);
  let changing = false;
  function mutate<T>(operation: () => T): T {
    if (changing) throw new Error('A pack registration change is already in progress');
    changing = true;
    try {
      return operation();
    } finally {
      changing = false;
    }
  }
  const registrationListeners = new Set<(packId: string) => void>();
  /**
   * `operation`, then every listener told `packId` once the registry takes changes again — when it committed, which
   * `changed()` marks, so a refused registration tells nobody and an unregistration whose cleanup then failed does
   */
  function mutateAndTell<T>(packId: string, operation: () => T): T {
    const before = revision;
    try {
      return mutate(operation);
    } finally {
      if (revision !== before) for (const listener of registrationListeners) listener(packId);
    }
  }
  const shutdownHooks = createShutdownHooks();

  let catalogDir: string | undefined;

  function refreshCatalog(packsDir = installedPacksDir?.() ?? catalogDir, disabled?: ReadonlySet<string>): InstalledPackBuild[] {
    const appSources = appPackSourcesDir?.();
    if (appPackSourcesDir)
      catalog.setAppPackSources(appSources === undefined ? { sources: [], problems: [] } : readAppPackSources(appSources));
    if (!packsDir) return [];
    disabled ??= disabledPackIds();
    const sources: PackCatalogSource[] = [];
    const problems: PackCatalogProblem[] = [];
    const previousByDir = new Map(catalog.getSnapshot().packs.map((entry) => [entry.dir, entry]));
    const discovered = readInstalledPackBuilds(packsDir);
    for (const entry of discovered) {
      const { id, dir } = entry;
      if (entry.build) {
        const { snapshot, integrity } = entry.build;
        sources.push({ snapshot, integrity, dir, enabled: !disabled.has(id) });
      } else {
        const previous = previousByDir.get(dir);
        problems.push({ id, dir, enabled: !disabled.has(id), message: `its declarations were refused: ${entry.problem}` });
        if (previous) sources.push({ snapshot: previous.snapshot, integrity: previous.integrity, dir, enabled: !disabled.has(id) });
      }
    }
    // The first discovery is boot's, which takes what is installed (`admitSettings`)
    catalog.replace(sources, problems, { reportConflicts: true, admitSettings: catalogDir !== undefined });
    catalogDir = packsDir;
    return discovered;
  }

  /** Bumped by every write, so whatever is derived from the registrations is rebuilt on its next read */
  let revision = 0;
  function changed(): void {
    revision++;
  }
  /** `build`'s result, rebuilt only when `stamp` changed since it last ran: by default, when the registrations changed */
  function derived<T>(build: () => T, stamp: () => number = () => revision): () => T {
    let builtAt = NaN;
    let value: T;
    return () => {
      const now = stamp();
      if (builtAt !== now) {
        value = build();
        builtAt = now;
      }
      return value;
    };
  }

  /** Order admitted owners once per registration set, before narrowing either line or caller subset. */
  const orderedMigrationOwners = derived(() =>
    packContentOrder([...admitted.values()].flatMap((pack) => (pack.migrationOwner ? [pack.migrationOwner] : []))),
  );

  function packMigrationTargets(line: 'app', packIds?: Iterable<string>): AppMigrationTarget[];
  function packMigrationTargets(line: 'pack', packIds?: Iterable<string>): PackMigrationTarget[];
  function packMigrationTargets(line: MigrationLine, packIds?: Iterable<string>): Array<AppMigrationTarget | PackMigrationTarget>;
  function packMigrationTargets(line: MigrationLine, packIds?: Iterable<string>): Array<AppMigrationTarget | PackMigrationTarget> {
    const wanted = packIds && new Set(packIds);
    const owners = orderedMigrationOwners().filter((owner) => !wanted || wanted.has(owner.id));
    if (line === 'app') return owners.map((owner) => ({ packId: owner.id, migrations: owner.migrations.app }));
    return owners.flatMap((owner) =>
      owner.version === undefined ? [] : [{ packId: owner.id, version: owner.version, migrations: owner.migrations.pack }],
    );
  }

  function registerPack(registration: PackRegistration, origin?: PackOrigin): void {
    mutateAndTell(registration.id, () => registerContributions(registration, origin, backendBindingProblem));
  }

  /** Register the content facet without claiming backend actors, roles or services. */
  function registerContentRuntime(runtime: ContentRuntime, origin: PackOrigin, appliers?: ContentApplier[]): void {
    const manifest = origin.manifest;
    if (!manifest) throw new Error(`Pack "${origin.id}" content runtime needs accepted manifest declarations`);
    const problem = _packDeclarationProblem(origin, runtime);
    if (problem) throw new Error(problem);
    mutateAndTell(runtime.id, () =>
      registerContributions(
        {
          id: runtime.id,
          declarationRevision: runtime.declarationRevision,
          settings: manifest.extensions?.settings,
          features: Object.fromEntries(
            Object.entries(manifest.features ?? {})
              .filter(([, feature]) => feature.settings !== undefined)
              .map(([id, feature]) => [id, { settings: feature.settings }]),
          ),
          ears: {
            entities: runtime.entities,
            relKinds: runtime.relKinds,
            roles: runtime.roles,
            ...(runtime.rowRules && { rowRules: runtime.rowRules }),
            ...(runtime.relationRules && { relationRules: runtime.relationRules }),
            ...(runtime.ranks && { ranks: runtime.ranks }),
          },
          repositories: runtime.repositories,
          contentWriters: runtime.contentWriters,
          appliers,
        },
        origin,
        (manifest) => contentBindingProblem(manifest, runtime, appliers),
      ),
    );
  }

  function serviceEnabled(owner: PackServiceOwner): boolean {
    if (owner.origin !== 'installed') return true;
    const snapshot = catalog.getSnapshot();
    const id = owner.declaration.id;
    return (
      snapshot.packs.find((pack) => pack.snapshot.manifest.id === id)?.enabled !== false
      && snapshot.problems.find((pack) => pack.id === id)?.enabled !== false
    );
  }

  function registerContributions(
    registration: PackRegistration,
    origin: PackOrigin | undefined,
    checkBinding: typeof backendBindingProblem,
    replacing = false,
    replacement?: PackReplacementOptions,
  ): string[] {
    if (origin)
      origin = Object.freeze({
        ...origin,
        ...(origin.manifest && { manifest: captureData(origin.manifest) }),
        ...(origin.buildFiles && { buildFiles: Object.freeze({ ...origin.buildFiles }) }),
        ...(origin.eventContracts && { eventContracts: captureData(origin.eventContracts) }),
      });
    if (registrations.has(registration.id) && !replacing) {
      throw new Error(`Pack "${registration.id}" is already registered`);
    }
    if (origin && (origin.id !== registration.id || (origin.manifest && origin.manifest.id !== registration.id))) {
      throw new Error(`Pack "${registration.id}" runtime identity does not match its accepted origin "${origin.id}"`);
    }
    const stepBindings = Array.isArray(registration.steps) ? registration.steps.map(captureStepBinding) : registration.steps;
    const checked = { ...registration, steps: stepBindings };
    checkFeatureIds(registration.id, Object.keys(registration.features ?? {}));
    const declarations = catalog.getSnapshot();
    checkAdmission({ registration: checked, origin, declarations, checkBinding });
    const staying = [...registrations.values()].filter((other) => other.id !== registration.id);
    checkEARS(registration, staying);
    checkProjections(registration, staying, registrations.get(registration.id));
    checkProvided(
      registration,
      [...admitted.values()].filter((other) => other.id !== registration.id),
    );

    let binding: ReturnType<typeof createPackServiceBinding> | undefined;
    const candidate = new Map(admitted);
    const native = origin ? undefined : declarations.native.find((pack) => pack.id === registration.id);
    const authored = declarations.sourcePacks.some((pack) => pack.manifest.id === registration.id);
    const serviceOwner: PackServiceOwner | undefined = origin?.manifest
      ? { origin: authored ? 'source' : 'installed', declaration: origin.manifest }
      : native
        ? { origin: 'native', declaration: native }
        : undefined;
    const selection = serviceOwner && assertPackServiceRequirements(declarations, serviceOwner);
    candidate.set(
      registration.id,
      admitContributions(
        checked,
        {
          steps: origin ? origin.manifest?.extensions?.steps : native?.steps,
          eventContracts: origin ? origin.eventContracts : native?.eventContracts,
          migrationOwner: origin ? origin.manifest : native,
          serviceOwner,
          servicesForAction: (label) => {
            // A pack declared by its `pack.ts` binds nothing: its steps run a script as any other code of it does
            if (!registration.bindServices) return scriptServices({ from: registration.id, via: `action:${label}` });
            if (!binding) throw new Error(`Pack "${registration.id}" has no accepted service binding for its steps`);
            return binding.servicesForAction(label);
          },
        },
        origin,
      ),
    );
    const nextTables = buildContributionTables(candidate.values());
    try {
      if (registration.bindServices) {
        if (!selection || !serviceOwner) throw new Error(`Pack "${registration.id}" needs accepted service declarations`);
        const accepted = candidate.get(registration.id)!;
        binding = createPackServiceBinding({
          caller: registration.id,
          selection,
          overrides: serviceOverrides,
          bind: registration.bindServices,
          provider: (id, name) => {
            // Own actors drain on their accepted services until the coordinator disposes the binding.
            if (id === registration.id)
              return accepted.services.has(name) ? { generation: accepted, value: accepted.services.get(name) } : undefined;
            const owner = admitted.get(id);
            if (!owner?.serviceOwner || !serviceEnabled(owner.serviceOwner) || !owner.services.has(name)) return;
            // Validate the requested API against its accepted provider, not a prospective replacement.
            _packServiceSelection({ ...packServiceDeclaration(serviceOwner), consumes: { services: [`${id}/${name}`] } }, (providerId) => {
              const active = admitted.get(providerId)?.serviceOwner;
              return active && serviceEnabled(active) ? packServiceDeclaration(active) : undefined;
            });
            return { generation: owner, value: owner.services.get(name) };
          },
        });
      }
    } catch (error) {
      const failures = binding?.dispose() ?? [];
      if (failures.length)
        throw new AggregateError(
          [error, ...failures.map((message) => new Error(message))],
          'Pack admission and provisional cleanup failed',
        );
      throw error;
    }
    const previousBinding = bindings.get(registration.id);
    registrations = new Map(registrations).set(registration.id, registration);
    origins = new Map(origins);
    if (origin) origins.set(registration.id, origin);
    else origins.delete(registration.id);
    admitted = candidate;
    tables = nextTables;
    if (binding) {
      bindings.set(registration.id, binding);
      binding.activate();
    } else bindings.delete(registration.id);
    loadProblems.delete(registration.id);
    changed();
    if (!previousBinding) return [];
    if (!replacement) return previousBinding.dispose();
    try {
      replacement.retireBinding(() => previousBinding.dispose());
      return [];
    } catch (error) {
      return [
        `Pack "${registration.id}" committed, but binding retirement could not be scheduled: ${String(error)}`,
        ...previousBinding.dispose(),
      ];
    }
  }

  function unregisterPack(packId: string): void {
    mutateAndTell(packId, () => {
      if (!registrations.has(packId)) throw new Error(`Pack "${packId}" is not registered`);
      const candidate = new Map(admitted);
      candidate.delete(packId);
      const nextTables = buildContributionTables(candidate.values());
      const binding = bindings.get(packId);
      bindings.delete(packId);
      registrations = new Map(registrations);
      registrations.delete(packId);
      origins = new Map(origins);
      origins.delete(packId);
      admitted = candidate;
      tables = nextTables;
      changed();
      const failures = binding?.dispose() ?? [];
      if (failures.length) throw new Error(`Pack "${packId}" is unregistered, but its binding cleanup failed: ${failures.join('; ')}`);
    });
  }

  function getRegisteredPackSystemIds(packId: string): string[] {
    return [...(admitted.get(packId)?.systems.keys() ?? [])];
  }

  function buildEventValidationMap(): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>();
    for (const pack of admitted.values()) {
      for (const [ref, system] of pack.systems) map.set(ref, new Set(system.receives));
    }
    // What pack code may send the host's own systems (`HostSystemEvents`): from a frontend too, so the client path
    // checks them as the backend's does. It runs where the host is registered.
    //
    // **Merged into whatever is already there, never set over it.** One of these refs is the bus, which is no
    // feature's system and so has no entry of its own; the rest name a host feature whose system declared its
    // incoming events a few lines above, and overwriting that entry would drop every event the system itself
    // accepts — leaving a system reachable only by the events packs may send it.
    if (registrations.has(HOST_PACK_ID)) {
      for (const [ref, types] of Object.entries(HOST_SYSTEM_EVENT_TYPES)) {
        const existing = map.get(ref);
        if (existing) for (const type of types) existing.add(type);
        else map.set(ref, new Set(types));
      }
    }
    return map;
  }

  function buildSurfaceEventValidationMap(): Map<string, SurfaceEventTypes> {
    const map = new Map<string, SurfaceEventTypes>();
    // Each pack's surfaces are under its own refs, the host's included, so no pack reaches another's entry
    for (const pack of admitted.values()) {
      for (const [ref, receives] of pack.surfaceEvents) map.set(ref, new Set(receives));
    }
    return map;
  }

  const eventValidationMap = derived(buildEventValidationMap);
  const surfaceEventValidationMap = derived(buildSurfaceEventValidationMap);
  /** What every registered pack ships of one kind, each by `<pack>/<id>` */
  const shipped = <T extends { id: string }>(of: (pack: PackRegistration) => readonly T[] | undefined) =>
    derived(
      () =>
        new Map([...registrations.values()].flatMap((pack) => (of(pack) ?? []).map((item) => [`${pack.id}/${item.id}`, item] as const))),
    );
  const services = derived((): Record<string, unknown> => Object.fromEntries([...admitted.values()].flatMap((pack) => [...pack.services])));

  return {
    catalog,
    refreshCatalog,
    registerPack,
    replacePack: (registration, origin, options) =>
      mutateAndTell(registration.id, () => {
        if (!registrations.has(registration.id)) throw new Error(`Pack "${registration.id}" is not registered`);
        return registerContributions(registration, origin, backendBindingProblem, true, options);
      }),
    registerContentRuntime,
    unregisterPack,
    onRegistrationChanged(listener) {
      registrationListeners.add(listener);
      return () => {
        registrationListeners.delete(listener);
      };
    },

    recordLoadProblem(packId, problem) {
      loadProblems.set(packId, problem);
    },
    ...createOperationClaims(),
    loadProblem: (packId) => catalog.getSnapshot().problems.find((problem) => problem.id === packId)?.message ?? loadProblems.get(packId),
    clearLoadProblem(packId) {
      loadProblems.delete(packId);
    },

    getRegisteredSystems() {
      const systems = new Map<string, PackSystemLogic>();
      for (const pack of admitted.values()) {
        for (const [ref, system] of pack.systems) systems.set(ref, system.machine);
      }
      return systems;
    },

    getRegisteredPackSystemIds,
    packOrigin: (packId) => origins.get(packId) ?? null,
    getPackRuntime(packId) {
      const origin = origins.get(packId);
      const contribution = admitted.get(packId);
      return origin && contribution ? { origin, registrationId: contribution.registrationId } : null;
    },
    loadedPacks: () => [...origins.values()],
    packMigrationTargets,

    // Both maps are keyed by the registered features' refs, the host's included
    systemIds: () => [...eventValidationMap().keys()] as FeatureRef[],
    surfaceIds: () => [...surfaceEventValidationMap().keys()] as FeatureRef[],

    getEventValidationMap: eventValidationMap,
    askKinds: (ref, type) => {
      for (const pack of admitted.values()) {
        const system = pack.systems.get(ref as FeatureRef);
        if (system) return system.asks.get(type);
      }
      return undefined;
    },
    getSurfaceEventValidationMap: surfaceEventValidationMap,

    ...createRegisteredEars(() => registrations.values(), derived),
    getRegisteredServices: services,

    getLifecycleHooks: () => [...registrations.values()].flatMap(({ id, lifecycle }) => (lifecycle ? [{ packId: id, ...lifecycle }] : [])),
    getPackRegistration: (packId) => registrations.get(packId) ?? null,
    scripts: shipped((pack) => pack.scripts),
    flows: shipped((pack) => pack.flows),
    documents: () => new Map([...origins].map(([id, { documents }]) => [id, documents])),
    flowEvents: derived(
      () =>
        new Map(
          [...registrations.values()].flatMap(({ features }) =>
            Object.values(features ?? {}).flatMap(({ flowEvents }) => Object.entries(flowEvents ?? {})),
          ),
        ),
    ),
    projections: () =>
      [...registrations.entries()].flatMap(([packId, pack]) =>
        Object.entries(pack.features ?? {}).flatMap(([featureId, feature]) =>
          Object.entries(feature.projections ?? {}).map(([name, projection]) => ({ name: `${packId}/${featureId}/${name}`, projection })),
        ),
      ),

    packContentTargets(packIds) {
      const wanted = packIds && new Set(packIds);
      // Dependency order over every pack. A pack the app ships declares no dependencies — it is what others
      // depend on — so it sorts ahead of them, which is the order the two separate paths used to produce by
      // running one after the other
      const ordered = packContentOrder(
        [...origins.values()]
          .filter((origin) => !wanted || wanted.has(origin.id))
          .map((origin) => ({ id: origin.id, dependencies: origin.manifest?.dependencies, origin })),
      );
      return ordered.map(({ origin }) => ({
        manifest: { id: origin.id, dependencies: origin.manifest?.dependencies },
        dir: origin.dir,
      }));
    },

    ...shutdownHooks,

    // The SDK's lookups (PackRegistryView)
    designation: (key) => tables.designations.get(key),
    stepDeclarations: catalog.steps,
    stepBindings: () => new Map(tables.steps.entries()),
    step: (key) => tables.steps.get(key)?.binding,
    steps: () => tables.steps.all().map((row) => row.binding),
    artifact: (key) => tables.artifacts.get(key),
    artifacts: () => [...tables.artifacts.values()],
    block: (key) => tables.blocks.get(key),
    blocks: () => [...tables.blocks.values()],
    contentWriters: (key) => tables.contentWriters.get(key),
    repository: (name) => tables.repositories.get(name),
    workerFile(packId, name) {
      const origin = origins.get(packId);
      if (!origin) throw new Error(`Pack "${packId}" was registered without the folder its workers are in`);
      return path.join(origin.dir, PACK_LAYOUT.workersDir, `${name}.cjs`);
    },
    appliers: (key) => tables.appliers.get(key),
    settingsCatalog: catalog.settings,
    onCatalogChanged: catalog.onChanged,
    surfaceDefaults: () =>
      Object.fromEntries(
        catalog
          .surfaces()
          .filter((surface) => surface.origin !== 'source' && surface.enabled === true && surface.declaration.defaultVisible !== undefined)
          .map((surface) => [surface.featureRef, surface.declaration.defaultVisible!]),
      ),
    help: catalog.help,
  };
}
