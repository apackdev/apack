// The packs whose code runs, the app's own among them, and what the SDK looks up in them (`HostRuntime.packs`). The app's
// composition root makes one, and so does each test file that needs packs. What each pack says of itself, whether its code
// runs or not, is the catalog's, which this holds.
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import { PACK_LAYOUT, type PackSnapshot } from '@apackdev/pack-format';
import { HOST_SYSTEM_EVENT_TYPES } from '@apackdev/sdk/events';
import {
  systemAnswers,
  systemTakes,
  type MigrationLine,
  type PackFeature,
  type PackLifecycleHooks,
  type PackManifest,
  type PackRegistration,
  type PackSystemLogic,
} from '@apackdev/sdk/framework';
import { HOST_PACK_ID, resolveName, type FeatureRef } from '@apackdev/sdk/ids';
import type { PackRegistryView } from '@apackdev/sdk/runtime';
import type { AppMigrationTarget, PackMigrationTarget } from '../migrations/index.ts';
import { readAppPackSources } from './app-sources.ts';
import { createPackCatalog, type PackCatalog } from './catalog.ts';
import type { InstalledPackBuild } from './discovery.ts';
import { packRecords, type PackRecord } from './installed.ts';
import { createOperationClaims, type PackOperationClaim } from './operation-claims.ts';
import { createRegisteredEars } from './registered-ears.ts';

/** A pack to run: its code bound to its manifest (`bindPack`), and where the rest of it is */
export interface LoadedPack {
  readonly registration: PackRegistration;
  readonly manifest: PackManifest;
  /** Its folder, for a pack of which content, pages or workers are read from it */
  readonly dir?: string;
  /** Which build of an installed pack it is. A pack without one comes with the program: the catalog has it for as long as it is registered */
  readonly build?: PackBuildFiles;
  /** The help of a pack that comes with the program. An installed one's is in the catalog */
  readonly help?: PackSnapshot['help'];
}

/** What a build was when it was loaded, whatever becomes of its folder since */
interface PackBuildFiles {
  readonly revision: string;
  /** Each file's checksum */
  readonly files: Readonly<Record<string, string>>;
}

/** An installed pack that runs */
export interface RunningPack extends LoadedPack {
  /** Another each time a pack is registered or replaced, by the same build too */
  readonly registrationId: string;
  readonly build: PackBuildFiles;
}

/** Where a pack's content is */
export interface PackContentTarget {
  readonly id: string;
  readonly dir: string;
}

export interface PackRegistry extends PackRegistryView {
  /** Every pack there is, those that are switched off or couldn't be loaded too */
  readonly catalog: PackCatalog;
  /** Reads the packs folder, and what the app itself ships, into the catalog again */
  refreshCatalog(packsDir?: string, records?: ReadonlyMap<string, PackRecord>): InstalledPackBuild[];
  /** Has a pack run. Throws when it can't, and nothing of it is registered then */
  registerPack(pack: LoadedPack): void;
  /** Has another build of an installed pack run in its place. Throws when it can't, and the one before runs on */
  replacePack(pack: LoadedPack): void;
  unregisterPack(packId: string): void;
  /** Tells of a pack that was registered, replaced or unregistered, once it is. Returns what ends it */
  onRegistrationChanged(listener: (packId: string) => void): () => void;
  /** Notes why an installed pack doesn't run although it is on, until it does or is stopped */
  recordLoadProblem(packId: string, problem: string): void;
  /** Why it doesn't, or why the app can't have it as it is */
  loadProblem(packId: string): string | undefined;
  clearLoadProblem(packId: string): void;
  /**
   * Holds a pack, or what one is installed from, for one operation: an install, an update, a removal, a toggle, a reload.
   * Null while another has it, so that a pack's files are never copied while its code is loaded from them
   */
  claimPackOperation(key: string): PackOperationClaim | null;
  /** Holds every pack, for replacing the app's data. Null while any is held */
  claimAllPackOperations(): PackOperationClaim | null;
  getPackRegistration(packId: string): PackRegistration | null;
  /** The installed packs that run, in the order they were registered */
  loadedPacks(): RunningPack[];
  /** What each pack does as it starts and stops, in the order they were registered */
  getLifecycleHooks(): Array<PackLifecycleHooks & { packId: string }>;
  /** The systems that the bus runs, by ref */
  getRegisteredSystems(): Map<string, PackSystemLogic>;
  getRegisteredPackSystemIds(packId: string): FeatureRef[];
  /** By a system's ref, the events it takes. Those of the host's own system are there too, once the host is registered */
  getEventValidationMap(): ReadonlyMap<string, ReadonlySet<string>>;
  /** Whether the system at `ref` answers the ask `name` */
  answersAsk(ref: string, name: string): boolean;
  /** The entity types, relation kinds and roles that there are: the host's and the registered packs' */
  getRegisteredEntityTypes(): ReadonlySet<string>;
  getRegisteredRelationKinds(): ReadonlySet<string>;
  getRegisteredRoles(): ReadonlySet<string>;
  /** What a row of an entity type is held to */
  getRowRules(type: string): RowRules | undefined;
  /** What a new row of an entity type has in the fields that whoever makes it doesn't give */
  getRowDefaults(type: string): Readonly<Record<string, unknown>> | undefined;
  /** What a link of a relation kind is held to, for a kind that has a rule */
  getRelationRules(kind: string): RelationRules | undefined;
  getRankIndexes(): Readonly<Record<string, RankDeclaration>>;
  /** Each registered pack's migrations of one line, in the order they were registered; with `packIds`, only of those */
  packMigrationTargets(line: 'app', packIds?: Iterable<string>): AppMigrationTarget[];
  packMigrationTargets(line: 'pack', packIds?: Iterable<string>): PackMigrationTarget[];
  /** Where each registered pack's content is, whether or not it ships any; with `packIds`, only of those */
  packContentTargets(packIds?: Iterable<string>): PackContentTarget[];
}

export interface PackRegistryOptions {
  /** The app's packs folder. A registry without one knows only of the packs that are registered with it */
  installedPacksDir?: () => string;
  /** The folder of the packs the app ships */
  appPackSourcesDir?: () => string | undefined;
}

export function createPackRegistry({ installedPacksDir, appPackSourcesDir }: PackRegistryOptions = {}): PackRegistry {
  const catalog = createPackCatalog();
  const packs = new Map<string, LoadedPack & { readonly registrationId: string }>();
  const loadProblems = new Map<string, string>();
  const listeners = new Set<(packId: string) => void>();
  let changing = false;
  /** Counts the changes to `packs`, for what is made of them */
  let revision = 0;

  /** Makes a change that either happens as a whole or throws before any of it does, then tells of it */
  function change(packId: string, make: () => void): void {
    if (changing) throw new Error('A pack registration change is already in progress');
    changing = true;
    try {
      make();
    } finally {
      changing = false;
    }
    for (const listener of listeners) listener(packId);
  }

  function put(pack: LoadedPack): void {
    const { id } = pack.manifest;
    packs.set(id, { ...pack, registrationId: randomUUID() });
    revision++;
    loadProblems.delete(id);
  }

  /** What `make` makes of the registered packs, made again once they changed */
  function derived<T>(make: () => T): () => T {
    let madeAt: number | undefined;
    let made: T;
    return () => {
      if (madeAt !== revision) {
        made = make();
        madeAt = revision;
      }
      return made;
    };
  }

  const registrations = (): PackRegistration[] => [...packs.values()].map(({ registration }) => registration);
  /** By name, what the packs have of one kind. Of two under one name, one of them of a pack that is being stopped, the later is it */
  const named = <T, Name extends string>(of: (registration: PackRegistration) => Iterable<readonly [Name, T]>) =>
    derived((): ReadonlyMap<Name, T> => new Map(registrations().flatMap((registration) => [...of(registration)])));
  /** The same of each feature, with its ref */
  const ofFeatures = <T>(of: (feature: PackFeature, ref: FeatureRef) => ReadonlyArray<readonly [string, T]>) =>
    named(({ id, features = {} }) => Object.entries(features).flatMap(([featureId, feature]) => of(feature, resolveName(featureId, id))));

  const systems = ofFeatures(({ system }, ref) => (system ? [[ref, system] as const] : []));
  const surfaces = ofFeatures(({ surface }, ref) => (surface ? [[ref, surface] as const] : []));
  const designations = ofFeatures(({ designation }, ref) => (designation ? [[designation, ref] as const] : []));
  const projections = ofFeatures(({ projections = {} }, ref) =>
    Object.entries(projections).map(([name, projection]) => [`${ref}/${name}`, projection] as const),
  );
  const asks = derived(() => new Map([...systems()].map(([ref, system]) => [ref, new Set(systemAnswers(system))])));
  const blocks = named(({ blocks = [] }) => blocks.map((block) => [block.type, block] as const));
  const contentWriters = named(({ contentWriters = {} }) => Object.entries(contentWriters));
  const services = derived((): Record<string, unknown> => Object.assign({}, ...registrations().map(({ services }) => services)));

  const eventsTaken = derived(() => {
    const taken = new Map([...systems()].map(([ref, system]) => [ref as string, new Set(systemTakes(system))]));
    if (packs.has(HOST_PACK_ID)) {
      // Beside what a system of the host's takes by itself: one of these refs is the bus, which is no feature's
      for (const [ref, types] of Object.entries(HOST_SYSTEM_EVENT_TYPES)) taken.set(ref, new Set([...(taken.get(ref) ?? []), ...types]));
    }
    return taken;
  });

  const folderOf = (packId: string, what: string): string => {
    const dir = packs.get(packId)?.dir;
    if (dir === undefined) throw new Error(`Pack "${packId}" was registered without the folder its ${what} are in`);
    return dir;
  };

  function wantedOf(packIds: Iterable<string> | undefined): LoadedPack[] {
    const wanted = packIds && new Set(packIds);
    return [...packs.values()].filter(({ manifest }) => !wanted || wanted.has(manifest.id));
  }
  function packMigrationTargets(line: 'app', packIds?: Iterable<string>): AppMigrationTarget[];
  function packMigrationTargets(line: 'pack', packIds?: Iterable<string>): PackMigrationTarget[];
  function packMigrationTargets(line: MigrationLine, packIds?: Iterable<string>): PackMigrationTarget[] {
    return wantedOf(packIds).map(({ manifest: { id, version }, registration: { migrations } }) => ({
      packId: id,
      version,
      migrations: migrations?.[line],
    }));
  }

  /** The folder the installed packs were last read from. The first time is the app's start, which takes them as they are */
  let packsDirRead: string | undefined;

  return {
    catalog,
    refreshCatalog(packsDir = installedPacksDir?.() ?? packsDirRead, records = packRecords()) {
      if (appPackSourcesDir) {
        const shipped = appPackSourcesDir();
        catalog.setAppPackSources(shipped === undefined ? { sources: [], problems: [] } : readAppPackSources(shipped));
      }
      if (packsDir === undefined) return [];
      const discovered = catalog.readInstalled(packsDir, records, { admitSettings: packsDirRead !== undefined });
      packsDirRead = packsDir;
      return discovered;
    },

    registerPack(pack) {
      const { manifest, help } = pack;
      change(manifest.id, () => {
        if (packs.has(manifest.id)) throw new Error(`Pack "${manifest.id}" is already registered`);
        if (!pack.build) catalog.declare({ manifest, ...(help && { help }) });
        put(pack);
      });
    },
    replacePack(pack) {
      const { id } = pack.manifest;
      change(id, () => {
        const replaced = packs.get(id);
        if (!replaced) throw new Error(`Pack "${id}" is not registered`);
        if (!replaced.build || !pack.build) throw new Error(`Pack "${id}" comes with the program, so no other build can take its place`);
        put(pack);
      });
    },
    unregisterPack(packId) {
      change(packId, () => {
        const pack = packs.get(packId);
        if (!pack) throw new Error(`Pack "${packId}" is not registered`);
        packs.delete(packId);
        revision++;
        if (!pack.build) catalog.withdraw(packId);
      });
    },
    onRegistrationChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    recordLoadProblem: (packId, problem) => void loadProblems.set(packId, problem),
    loadProblem: (packId) => catalog.getSnapshot().problems.find(({ id }) => id === packId)?.message ?? loadProblems.get(packId),
    clearLoadProblem: (packId) => void loadProblems.delete(packId),
    ...createOperationClaims(),

    getPackRegistration: (packId) => packs.get(packId)?.registration ?? null,
    loadedPacks: () => [...packs.values()].flatMap((pack) => (pack.build ? [{ ...pack, build: pack.build }] : [])),
    getLifecycleHooks: () => registrations().flatMap(({ id, lifecycle }) => (lifecycle ? [{ packId: id, ...lifecycle }] : [])),
    packMigrationTargets,
    packContentTargets: (packIds) => wantedOf(packIds).flatMap(({ manifest: { id }, dir }) => (dir === undefined ? [] : [{ id, dir }])),

    getRegisteredSystems: () => new Map(systems()),
    getRegisteredPackSystemIds: (packId) =>
      Object.entries(packs.get(packId)?.registration.features ?? {}).flatMap(([id, { system }]) =>
        system ? [resolveName(id, packId)] : [],
      ),
    getEventValidationMap: eventsTaken,
    answersAsk: (ref, name) => asks().get(ref)?.has(name) ?? false,
    ...createRegisteredEars(registrations, derived),

    // What the SDK looks up (`PackRegistryView`)
    catalogPacks: () => catalog.getSnapshot().packs,
    settingsCatalog: catalog.settings,
    onCatalogChanged: catalog.onChanged,
    help: catalog.help,
    surfaceDefaults: () =>
      Object.fromEntries(
        catalog
          .getSnapshot()
          .packs.flatMap(({ manifest: { id, features }, enabled }) =>
            Object.entries(features).flatMap(([featureId, { surface }]) =>
              enabled && surface?.defaultVisible !== undefined ? [[resolveName(featureId, id), surface.defaultVisible]] : [],
            ),
          ),
      ),
    systemIds: () => [...eventsTaken().keys()] as FeatureRef[],
    surfaceIds: () => [...surfaces().keys()] as FeatureRef[],
    designation: (role) => designations().get(role),
    block: (type) => blocks().get(type),
    blocks: () => [...blocks().values()],
    getRegisteredServices: services,
    scripts: named(({ id, scripts = [] }) => scripts.map((script) => [`${id}/${script.id}`, script] as const)),
    flows: named(({ id, flows = [] }) => flows.map((flow) => [`${id}/${flow.id}`, flow] as const)),
    steps: named(({ id, steps = {} }) => Object.entries(steps).map(([name, step]) => [`${id}/${name}`, step] as const)),
    flowEvents: ofFeatures(({ flowEvents = {} }) => Object.entries(flowEvents)),
    projections: () => [...projections()].map(([name, projection]) => ({ name, projection })),
    documents: derived(
      () =>
        new Map(
          [...packs].map(([id, { manifest }]) => [
            id,
            manifest.documents ? path.join(folderOf(id, 'pages'), PACK_LAYOUT.documentsDir) : undefined,
          ]),
        ),
    ),
    contentWriters: (entity) => contentWriters().get(entity),
    appliers: (packId) => packs.get(packId)?.registration.appliers ?? [],
    workerFile: (packId, name) => path.join(folderOf(packId, 'workers'), PACK_LAYOUT.workersDir, `${name}.cjs`),
  };
}
