// What windows follow of the packs: the list that Settings draws, and what a window builds its surfaces, forms and
// editors from: the packs' declarations, and which of them run.
import { satisfies } from 'semver';
import { parsePackDependency } from '@apackdev/pack-format';
import { describeContentKey } from '@apackdev/sdk/content';
import { boundEars } from '@apackdev/sdk/ears';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { _packEntityTypes, _packRelationTypes, _packRoles } from '@apackdev/sdk/framework';
import { resolveName } from '@apackdev/sdk/ids';
import { reportError } from '@apackdev/sdk/logger';
import { hasOwn } from '@apackdev/sdk/utils/pure';
import { appliedContent } from '../../../app-state/index.ts';
import { devServerUrl } from '../../../packs/dev-server.ts';
import { dslDefinitions } from '../../../packs/catalog-dsl.ts';
import { packRecord, packRecords } from '../../../packs/installed.ts';
import { getLoadedPackEntries, PACK_LAYOUT } from '../../../packs/layout.ts';
import type { LoadedPackEntry } from '../../../packs/layout-types.ts';
import type { InstalledPackSummary, PackRegistry } from '../../../packs/registry.ts';
import { hostView } from '../../../views/index.ts';
import type { DeclaredPacksView, PackListView } from '../asks.ts';

/** The last apply's unresolved offers and kept items, in stable key order */
function contentOffersOf(packId: string): Pick<InstalledPackSummary, 'contentOffers' | 'contentKept'> {
  const items = Object.entries(appliedContent.get(packId).items).sort(([a], [b]) => a.localeCompare(b));
  return {
    contentOffers: items.flatMap(([key, item]) => (item.offer ? [{ key, label: describeContentKey(key), ...item.offer }] : [])),
    contentKept: items.flatMap(([key, item]) => (item.dismissed && !item.offer ? [{ key, label: describeContentKey(key) }] : [])),
  };
}

/** Accepted declarations describe a pack independently of whether its executable bindings are running. */
function summarize(registry: PackRegistry): InstalledPackSummary[] {
  const catalog = registry.catalog.getSnapshot();
  const surfaces = new Map(
    registry.catalog
      .surfaces()
      .filter((surface) => surface.origin === 'installed')
      .map((surface) => [surface.featureRef, surface.declaration]),
  );
  const references = new Map(
    registry.catalog
      .references()
      .filter((entry) => entry.origin === 'installed')
      .map((entry) => [entry.featureRef, entry.declaration]),
  );
  const records = packRecords();
  const installed = new Map(catalog.packs.map((entry) => [entry.snapshot.manifest.id, entry]));
  const unusable = new Set(catalog.problems.map((problem) => problem.id));
  const base = (id: string, dir: string, enabled: boolean) => {
    const record = packRecord(id, records);
    const source = catalog.appPackSources.find((source) => source.id === id);
    const sourceProblem = catalog.appPackSourceProblems
      .filter((problem) => problem.id === id)
      .map((problem) => problem.message)
      .join('; ');
    const appUpdate =
      record.updatesWith === 'app' && source && !sourceProblem && source.sourceRevision !== record.shippedRevision
        ? { id, name: source.snapshot.manifest.name, version: source.snapshot.manifest.version, sourceRevision: source.sourceRevision }
        : undefined;
    return {
      id,
      dir,
      enabled,
      updatesWith: record.updatesWith ?? 'user',
      installedAt: record.installedAt,
      installedFrom: record.installedFrom,
      availableVersion: record.updatesWith === 'app' ? undefined : record.availableVersion,
      updateCheckError: record.updatesWith === 'app' ? undefined : record.updateCheckError,
      appUpdate,
      appSourceProblem:
        record.updatesWith === 'app' ? sourceProblem || (!source ? "This version of apack doesn't include it" : undefined) : undefined,
      loadProblem: registry.loadProblem(id),
      dependencyProblems: [],
      ...contentOffersOf(id),
    };
  };
  const packs: InstalledPackSummary[] = catalog.packs.map(({ snapshot, integrity, dir, enabled }) => {
    const { manifest } = snapshot;
    const features = Object.entries(manifest.features ?? {}).map(([id, feature]) => ({
      id,
      description: feature.description,
      designation: feature.designation,
      hasSystem: !!feature.system,
      surface: surfaces.get(resolveName(id, manifest.id)),
      references: references.get(resolveName(id, manifest.id)),
      services: Object.keys(feature.services ?? {}),
    }));
    const extensions = manifest.extensions;
    const dependencyProblems = Object.entries(manifest.dependencies ?? {}).flatMap(([id, spec]) => {
      const { range } = parsePackDependency(spec);
      const requires = `Requires ${id}${range === '*' ? '' : ` (${range})`}`;
      if (unusable.has(id)) return [`${requires}, but the installed version can't be used.`];
      const provider = installed.get(id);
      if (!provider) return [`${requires}, which isn't installed.`];
      const { version } = provider.snapshot.manifest;
      if (range !== '*' && !satisfies(version, range, { includePrerelease: true })) {
        return [`${requires}, but version ${version} is installed.`];
      }
      if (!provider.enabled) return [`${requires}, which is turned off.`];
      const problem = registry.loadProblem(id);
      return problem ? [`${requires}, which isn't running: ${problem}`] : [];
    });
    return {
      ...base(manifest.id, dir, enabled),
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      hostVersion: manifest.hostVersion,
      dependencyProblems,
      permissions: [...(manifest.permissions ?? [])],
      entities: { ..._packEntityTypes(manifest) },
      entityCount: Object.keys(_packEntityTypes(manifest)).length,
      hasFrontend: !!integrity && hasOwn(integrity.files, PACK_LAYOUT.feEntry),
      features,
      systems: features.filter((feature) => feature.hasSystem).map((feature) => resolveName(feature.id, manifest.id)),
      services: [...Object.keys(extensions?.services ?? {}), ...features.flatMap((feature) => feature.services)],
      steps: Object.values(manifest.definition?.features ?? {}).flatMap(({ steps = {} }) => Object.keys(steps)),
      artifacts: Object.keys(extensions?.artifacts ?? {}),
      blocks: Object.keys(extensions?.blocks ?? {}),
      relKinds: { ..._packRelationTypes(manifest) },
      roles: { ..._packRoles(manifest) },
      migrationCount: Object.values(manifest.migrations ?? {}).reduce((count, line) => count + Object.keys(line).length, 0),
      lifecycleHooks: Object.keys(manifest.lifecycle ?? {}),
    };
  });
  const accepted = new Set(packs.map((pack) => pack.id));
  for (const problem of catalog.problems) {
    if (accepted.has(problem.id)) continue;
    packs.push({
      ...base(problem.id, problem.dir, problem.enabled),
      name: problem.id,
      entities: {},
      entityCount: 0,
      hasFrontend: false,
      permissions: [],
      systems: [],
      services: [],
      steps: [],
      artifacts: [],
      blocks: [],
      relKinds: {},
      roles: {},
      migrationCount: 0,
      lifecycleHooks: [],
      features: [],
    });
  }
  return packs;
}

/** The packs that run, the built-in ones first. `apack pack dev` serves a pack's frontend from its source */
function runningPacks(registry: PackRegistry): LoadedPackEntry[] {
  const { env, userDataDir } = resolveAppEnvironment();
  return getLoadedPackEntries(registry).map((pack) => {
    const url = env === 'development' ? devServerUrl(userDataDir, pack.id, '') : null;
    return url ? { ...pack, feEntry: PACK_LAYOUT.feEntry, developmentBaseUrl: url } : pack;
  });
}

const withoutDefinitions = <T extends { dslDefinitions?: unknown }>({ dslDefinitions: _definitions, ...declared }: T) => declared;

/** The packs' views, and what tells whoever follows the list that it changed in a way nothing else says */
export function createPackViews(registry: PackRegistry) {
  const listeners = new Set<() => void>();
  const onRegistryChanged = (listener: () => void) => {
    const stops = [registry.onCatalogChanged(listener), registry.onRegistrationChanged(listener)];
    return () => stops.forEach((stop) => stop());
  };

  const list = (): PackListView => {
    const { appPackSources, appPackSourceProblems } = registry.catalog.getSnapshot();
    return {
      packs: summarize(registry),
      appPackSources: appPackSources.map(({ id, snapshot, sourceRevision }) => ({
        id,
        name: snapshot.manifest.name,
        version: snapshot.manifest.version,
        sourceRevision,
      })),
      appPackSourceProblems: appPackSourceProblems.map(({ id, message }) => ({ id, message })),
    };
  };

  const catalog = (): DeclaredPacksView => {
    const { native, packs, problems, sourcePacks } = registry.catalog.getSnapshot();
    return {
      native: native.map(withoutDefinitions),
      packs: packs.map(({ integrity: _integrity, ...pack }) => ({ ...pack, snapshot: withoutDefinitions(pack.snapshot) })),
      problems,
      sourcePacks,
      running: runningPacks(registry),
    };
  };

  return {
    views: {
      list: hostView(list, (listener) => {
        const stop = onRegistryChanged(listener);
        listeners.add(listener);
        // What a pack's content offers the user is rows, which an apply, a reset or a backup import writes too
        const offers = boundEars().watch(() => appliedContent.all(), { next: listener, error: listener });
        return () => {
          stop();
          listeners.delete(listener);
          offers.stop();
        };
      }),
      catalog: hostView(catalog, onRegistryChanged),
      dslDefinitions: hostView(() => dslDefinitions(registry.catalog.getSnapshot()), registry.onCatalogChanged),
    },
    /**
     * Reads the packs directory again. A read that fails can't undo the operation it follows, so it is reported and
     * what was read before stands
     */
    refresh(): void {
      try {
        registry.refreshCatalog(resolveAppEnvironment().packsDir);
      } catch (error) {
        reportError({ source: 'packs', operation: 'refresh', severity: 'error', error });
      }
      // Why a pack didn't load, or what its record says of updates, is in the list and in no declaration
      for (const listener of listeners) listener();
    },
  };
}
