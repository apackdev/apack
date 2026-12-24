// Which packs there are, and what each says of itself: the ones that come with the program and the installed ones, those that
// are switched off among them, whether or not any of their code runs. The settings and the help the app knows of are read
// from it, and a window draws its menu and its lists from it (`fe/pack-catalog.ts`).
import { isDeepStrictEqual } from 'node:util';
import type { PackSnapshot } from '@apackdev/pack-format';
import {
  _appSettingsDefinition,
  type CatalogPack,
  type DslDefinitions,
  type HelpCatalog,
  type PackManifest,
  type SettingsCatalog,
} from '@apackdev/sdk/framework';
import { resolveName } from '@apackdev/sdk/ids';
import { createLogger } from '@apackdev/sdk/logger';
import type { AppPackSources } from './app-sources.ts';
import { claimProblems } from './claims.ts';
import { readInstalledPackBuilds, type InstalledPackBuild } from './discovery.ts';
import type { PackRecord } from './installed.ts';

const logger = createLogger('pack-catalog');

export interface CatalogEntry extends CatalogPack, Pick<PackSnapshot, 'help' | 'dslDefinitions'> {
  /** Its folder, for one that is installed */
  readonly dir?: string;
}

/** An installed pack that the app can't have as it is: its build can't be read, or a name of it is another pack's */
export interface CatalogProblem {
  readonly id: string;
  readonly dir: string;
  readonly enabled: boolean;
  /** What it says of itself, for one that can be read */
  readonly manifest?: PackManifest;
  readonly message: string;
}

export interface CatalogSnapshot {
  readonly revision: number;
  /** Those that come with the program first */
  readonly packs: readonly CatalogEntry[];
  /** One whose build can't be read any more is in `packs` as well, as it was when it could */
  readonly problems: readonly CatalogProblem[];
  /** What the app could install, restore or update from its own copy */
  readonly appPackSources: AppPackSources;
}

export function createPackCatalog() {
  let current: CatalogSnapshot = { revision: 0, packs: [], problems: [], appPackSources: { sources: [], problems: [] } };
  let settings = settingsCatalogOf([]);
  let settingsAdmission: ((settings: SettingsCatalog) => void) | undefined;
  const listeners = new Set<() => void>();
  const own = () => current.packs.filter(({ dir }) => dir === undefined);

  /** Takes the changes, if they are any, and tells of them */
  function publish(changes: Partial<Omit<CatalogSnapshot, 'revision'>>, { admitSettings = true } = {}): void {
    const { revision, ...before } = current;
    const next = { ...before, ...changes };
    if (isDeepStrictEqual(before, next)) return;
    // Whoever compiled the settings goes by their identity, so a change that leaves them as they are leaves it too
    const candidate = settingsCatalogOf(next.packs, settings.revision);
    const nextSettings = isDeepStrictEqual(settings, candidate) ? settings : { ...candidate, revision: revision + 1 };
    if (admitSettings && nextSettings !== settings) settingsAdmission?.(nextSettings);
    current = { revision: revision + 1, ...next };
    settings = nextSettings;
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        logger.error('A listener of the pack catalog failed', error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  /** `packs` with `pack` in place of the one with its id. Throws when a name of it is taken by one that is on */
  function withPack(packs: readonly CatalogEntry[], pack: CatalogEntry): CatalogEntry[] {
    const others = packs.filter(({ manifest }) => manifest.id !== pack.manifest.id);
    const problem = claimProblems([...others, pack]).get(pack.manifest.id);
    if (problem) throw new Error(problem);
    return [...others, pack];
  }

  return {
    getSnapshot: () => current,
    get: (packId: string): CatalogEntry | undefined => current.packs.find(({ manifest }) => manifest.id === packId),
    settings: () => settings,
    help: (): HelpCatalog => helpOf(current.packs),
    dslDefinitions: (): DslDefinitions =>
      Object.fromEntries(
        current.packs.flatMap(({ manifest, dslDefinitions }) => (dslDefinitions ? [[manifest.id, dslDefinitions] as const] : [])),
      ),
    onChanged(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Has every change to the settings there are looked at, which throws to refuse it: a value the user chose has to stay one that can be */
    setSettingsAdmission(admit: (settings: SettingsCatalog) => void): void {
      settingsAdmission = admit;
    },

    /** Throws when the pack couldn't be there beside the others: a name of it is taken, or a setting of it wouldn't take what the user chose */
    assertFits(pack: Pick<CatalogEntry, 'manifest' | 'enabled'>): void {
      const packs = withPack(current.packs, pack);
      settingsAdmission?.(settingsCatalogOf(packs, settings.revision));
    },

    /** Has a pack that comes with the program, always on. Throws when it doesn't fit beside the others */
    declare(pack: Omit<CatalogEntry, 'enabled' | 'dir' | 'build'>): void {
      const { id } = pack.manifest;
      if (current.packs.some(({ manifest }) => manifest.id === id)) throw new Error(`Pack "${id}" is declared twice`);
      const installed = current.packs.filter(({ dir }) => dir !== undefined);
      withPack(current.packs, { ...pack, enabled: true });
      publish({ packs: [...own(), { ...pack, enabled: true }, ...installed] });
    },
    withdraw(packId: string): void {
      publish({ packs: current.packs.filter(({ manifest, dir }) => dir !== undefined || manifest.id !== packId) });
    },

    setAppPackSources(appPackSources: AppPackSources): void {
      publish({ appPackSources });
    },

    /**
     * Takes the packs in `packsDir` for the installed ones, and answers what it read of each. One that can't be there beside
     * the others is left out, with the problem: of two packs with a name in common the one that comes with the app keeps it,
     * and else the first by id. `admitSettings: false` takes what is installed whatever it makes of the stored settings
     */
    readInstalled(
      packsDir: string,
      records: ReadonlyMap<string, PackRecord>,
      { admitSettings = true }: { admitSettings?: boolean } = {},
    ): InstalledPackBuild[] {
      const discovered = readInstalledPackBuilds(packsDir);
      const isEnabled = (id: string) => records.get(id)?.enabled ?? true;
      const isOfTheApp = (id: string) => Number(records.get(id)?.updatesWith === 'app');
      const before = new Map(current.packs.map((entry) => [entry.dir, entry]));
      const problems = discovered.flatMap(({ id, dir, problem }): CatalogProblem[] =>
        problem === undefined ? [] : [{ id, dir, enabled: isEnabled(id), message: `its build can't be read: ${problem}` }],
      );
      const readable = discovered
        .flatMap(({ id, dir, build }): CatalogEntry[] => {
          const entry = build ? entryOf(build, dir) : before.get(dir);
          return entry ? [{ ...entry, enabled: isEnabled(id) }] : [];
        })
        .sort(({ manifest: { id: a } }, { manifest: { id: b } }) => isOfTheApp(b) - isOfTheApp(a) || a.localeCompare(b));
      const taken = claimProblems([...own(), ...readable]);
      publish(
        {
          packs: [...own(), ...readable.filter(({ manifest }) => !taken.has(manifest.id))],
          problems: [
            ...problems,
            ...readable.flatMap(({ manifest, dir, enabled }): CatalogProblem[] => {
              const { id } = manifest;
              return taken.has(id) ? [{ id, dir: dir!, enabled, manifest, message: taken.get(id)! }] : [];
            }),
          ],
        },
        { admitSettings },
      );
      return discovered;
    },
  };
}

export type PackCatalog = ReturnType<typeof createPackCatalog>;

const entryOf = (
  { manifest, snapshot, revision }: NonNullable<InstalledPackBuild['build']>,
  dir: string,
): Omit<CatalogEntry, 'enabled'> => ({
  manifest,
  dir,
  build: revision,
  ...(snapshot.help && { help: snapshot.help }),
  ...(snapshot.dslDefinitions && { dslDefinitions: snapshot.dslDefinitions }),
});

/** The app's own settings and those that `packs` say they have */
export function settingsCatalogOf(packs: ReadonlyArray<{ readonly manifest: PackManifest }>, revision = 0): SettingsCatalog {
  return {
    revision,
    app: _appSettingsDefinition,
    packs: Object.fromEntries(packs.flatMap(({ manifest: { id, settings } }) => (settings ? [[id, settings]] : []))),
    features: Object.fromEntries(
      packs.flatMap(({ manifest: { id, features } }) =>
        Object.entries(features).flatMap(([featureId, { settings }]) => (settings ? [[resolveName(featureId, id), settings]] : [])),
      ),
    ),
  };
}

/** Every pack's articles: by the pack's name, and each pack's in the order it gives them */
function helpOf(packs: readonly CatalogEntry[]): HelpCatalog {
  const articles = packs.flatMap(({ manifest: { id: packId, name: packName }, help = [] }) =>
    help.map((article) => ({ ...article, packId, packName })),
  );
  return {
    articles: articles.sort(
      (a, b) =>
        a.packName.localeCompare(b.packName)
        || a.packId.localeCompare(b.packId)
        || (a.order ?? Infinity) - (b.order ?? Infinity)
        || a.title.localeCompare(b.title),
    ),
  };
}

/** The packs in `packsDir`, for a tool that needs every one that is on: it throws where the app would start without one */
export function installedPackCatalog(packsDir: string, records: ReadonlyMap<string, PackRecord>): PackCatalog {
  const catalog = createPackCatalog();
  catalog.readInstalled(packsDir, records);
  const problem = catalog.getSnapshot().problems.find(({ enabled }) => enabled);
  if (problem) throw new Error(`Pack "${problem.id}" in ${problem.dir}: ${problem.message}`);
  return catalog;
}
