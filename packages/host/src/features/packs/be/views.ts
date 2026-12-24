// What windows follow of the packs: the list that Settings draws, and what a window builds its surfaces, forms and
// editors from: what each pack says of itself, and which of them run.
import { describeContentKey } from '@apackdev/sdk/content';
import { boundEars } from '@apackdev/sdk/ears';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { PackManifest } from '@apackdev/sdk/framework';
import { reportError } from '@apackdev/sdk/events';
import { appliedContent } from '../../../app-state/index.ts';
import type { AppPackSource } from '../../../packs/app-sources.ts';
import { devServerUrl } from '../../../packs/dev-server.ts';
import { packRecord, packRecords } from '../../../packs/installed.ts';
import { getLoadedPackEntries, PACK_LAYOUT } from '../../../packs/layout.ts';
import type { LoadedPackEntry } from '../../../packs/layout-types.ts';
import type { PackRegistry } from '../../../packs/registry.ts';
import { hostView } from '../../../views/index.ts';
import type { AppPackSourceSummary, InstalledPackSummary, PackCatalogUpdate, PackListView } from '../asks.ts';

/** The last apply's unresolved offers and kept items, in stable key order */
function contentOffersOf(packId: string): Pick<InstalledPackSummary, 'contentOffers' | 'contentKept'> {
  const items = Object.entries(appliedContent.get(packId).items).sort(([a], [b]) => a.localeCompare(b));
  return {
    contentOffers: items.flatMap(([key, item]) => (item.offer ? [{ key, label: describeContentKey(key), ...item.offer }] : [])),
    contentKept: items.flatMap(([key, item]) => (item.dismissed && !item.offer ? [{ key, label: describeContentKey(key) }] : [])),
  };
}

const summaryOf = ({ id, manifest: { name, version }, sourceRevision }: AppPackSource): AppPackSourceSummary => ({
  id,
  name,
  version,
  sourceRevision,
});

/** The installed packs, those that the app can't have as they are among them, by name */
function installedPacksOf(registry: PackRegistry): InstalledPackSummary[] {
  const { packs, problems, appPackSources } = registry.catalog.getSnapshot();
  const records = packRecords();
  const sources = new Map(appPackSources.sources.map((source) => [source.id, source]));
  const summarize = (id: string, dir: string, enabled: boolean, manifest?: PackManifest): InstalledPackSummary => {
    const {
      updatesWith = 'user',
      installedAt,
      installedFrom,
      availableVersion,
      updateCheckError,
      shippedRevision,
    } = packRecord(id, records);
    const common = { id, name: manifest?.name ?? id, manifest, dir, enabled, updatesWith, installedAt, installedFrom };
    const problem = { loadProblem: registry.loadProblem(id), ...contentOffersOf(id) };
    if (updatesWith !== 'app') return { ...common, availableVersion, updateCheckError, ...problem };
    const source = sources.get(id);
    const unusable = appPackSources.problems.filter((each) => each.id === id).map(({ message }) => message);
    return {
      ...common,
      ...(source && source.sourceRevision !== shippedRevision && { appUpdate: summaryOf(source) }),
      ...(!source && { appSourceProblem: unusable.join('; ') || "This version of apack doesn't include it" }),
      ...problem,
    };
  };
  const readable = packs.flatMap(({ manifest, dir, enabled }) =>
    dir === undefined ? [] : [summarize(manifest.id, dir, enabled, manifest)],
  );
  const isListed = new Set(readable.map(({ id }) => id));
  const others = problems
    .filter(({ id }) => !isListed.has(id))
    .map(({ id, dir, enabled, manifest }) => summarize(id, dir, enabled, manifest));
  return [...readable, ...others].sort((a, b) => a.name.localeCompare(b.name));
}

/** The installed packs that run. `apack pack dev` serves a pack's frontend from its source */
function runningPacks(registry: PackRegistry): LoadedPackEntry[] {
  const { env, userDataDir } = resolveAppEnvironment();
  return getLoadedPackEntries(registry).map((pack) => {
    const url = env === 'development' ? devServerUrl(userDataDir, pack.id, '') : null;
    return url ? { ...pack, feEntry: PACK_LAYOUT.feEntry, developmentBaseUrl: url } : pack;
  });
}

/** The packs' views, and what tells whoever follows the list that it changed in a way nothing else says */
export function createPackViews(registry: PackRegistry) {
  const listeners = new Set<() => void>();
  const onRegistryChanged = (listener: () => void) => {
    const stops = [registry.onCatalogChanged(listener), registry.onRegistrationChanged(listener)];
    return () => stops.forEach((stop) => stop());
  };

  const list = (): PackListView => {
    const { sources, problems } = registry.catalog.getSnapshot().appPackSources;
    return {
      packs: installedPacksOf(registry),
      appPackSources: sources.map(summaryOf),
      appPackSourceProblems: problems.map(({ id, message }) => ({ id, message })),
    };
  };

  const catalog = (): PackCatalogUpdate => {
    const { packs } = registry.catalog.getSnapshot();
    return { packs: packs.map(({ manifest, enabled, build }) => ({ manifest, enabled, build })), running: runningPacks(registry) };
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
      dslDefinitions: hostView(registry.catalog.dslDefinitions, registry.onCatalogChanged),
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
      // Why a pack didn't load, or what its record says of updates, is in the list and in no manifest
      for (const listener of listeners) listener();
    },
  };
}
