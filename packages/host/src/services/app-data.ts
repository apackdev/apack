// services.appData: reset, back up and restore the app's stored data
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import type { ProjectionRunner } from '@apackdev/sdk/runtime';
import { AppDataBusyError, type AppDataService, type RunHistory, type SettingsAdmin } from '@apackdev/sdk/services';
import type { OpenEars } from '@apackdev/sdk/ears';
import type { DataReplacedBy } from '@apackdev/sdk/framework';
import { holdToRules } from '../database/schema.ts';
import {
  databaseBackupStore,
  exportDatabase,
  forgetRestore,
  importDatabase,
  inspectBackup,
  isHalfRestored,
  type BackupStores,
} from '../backup/index.ts';
import { secretsStore } from '../secrets/index.ts';
import { _getMediaPath, getAppVersion, resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { PackRegistry } from '../packs/registry.ts';
import { startPacks, type StopPack } from '../packs/runtime/start.ts';
import { shutDownPacks, untilEnded } from '../packs/runtime/stop.ts';
import { createSettingsBackupValidator } from '../features/settings/be/backup.ts';

/**
 * `endWork` has the packs end what they are doing before any of the data is replaced, and `onReplaced` runs once the packs
 * have started over what is there then, which after an import that failed is what was there before. What becomes of either is
 * the caller's: replacing the data is this service's job, and telling the app is not.
 */
export function createAppData({
  data: { engine, ears },
  history,
  registry,
  settings,
  stopPack,
  endWork,
  onReplaced,
  projections,
}: {
  data: OpenEars;
  /** The run history and its database, which a backup copies and a reset empties with the app's */
  history: { service: RunHistory; engine: OpenEars['engine'] };
  registry: PackRegistry;
  settings: SettingsAdmin;
  stopPack: StopPack;
  endWork: () => Promise<void>;
  onReplaced: (by: DataReplacedBy) => void;
  /** The engine's projections, caught up once the data is replaced */
  projections: ProjectionRunner;
}): AppDataService & { replacedElsewhere(): Promise<void> } {
  const stores: BackupStores = { database: databaseBackupStore(engine), runHistory: databaseBackupStore(history.engine) };
  let being: 'backed up' | 'replaced' | undefined;
  /** One thing at a time with all of the data: a backup copies the media that a replacement takes away */
  async function alone<T>(as: 'backed up' | 'replaced', operation: () => Promise<T>): Promise<T> {
    if (being) throw new AppDataBusyError(`Your data is already being ${being}. Try again when that's done.`);
    being = as;
    try {
      return await operation();
    } finally {
      being = undefined;
    }
  }

  /** And it isn't replaced while a pack is being installed or changed, since both write the same data */
  const exclusive = <T>(operation: () => Promise<T>): Promise<T> =>
    alone('replaced', async () => {
      using claim = registry.claimAllPackOperations();
      if (!claim) throw new AppDataBusyError("A pack is being installed or changed. Try again when that's done.");
      // Yield out of any caller's synchronous `@apackdev/state` step (`host.transact`) before running
      // whole-store operations (`engine.admin.clear()`, `adoptReplacement()`, `importDatabase()`), which are
      // refused while a unit is open.
      await Promise.resolve();
      return await operation();
    });

  /** What a backup is held to here, asked before each: a pack may have come or gone */
  const demands = () => ({
    entityTypes: Object.keys(registry.dataRules().entities),
    validate: createSettingsBackupValidator(registry.settingsCatalog()),
  });

  /**
   * Has `replace` put other data in the place of what there is, between the end of what the packs were doing and their start
   * over the new data, which is `replace`'s to do. What they still write as they end goes into the data that is about to go
   */
  async function replaceData<T>(by: DataReplacedBy, replace: () => Promise<T>): Promise<T> {
    try {
      await untilEnded('the packs', Promise.all([endWork(), shutDownPacks(registry.getLifecycleHooks())]));
      return await settings.whileReplacingData(replace);
    } finally {
      onReplaced(by);
    }
  }

  return {
    // The app as a fresh boot leaves it: the media goes, the packs stop as when the app exits, the stores empty, then the
    // packs start as a boot starts them (onInit, migrations, content). Their systems keep running.
    async reset() {
      await exclusive(async () => {
        // Before the rest, since it is what may fail: the packs still run then, over data that is whole
        await fsp.rm(_getMediaPath(), { recursive: true, force: true, maxRetries: 5 });
        await replaceData('reset', async () => {
          engine.admin.clear();
          history.engine.admin.clear();
          // Stored API keys go too, with their data keys, after the database is emptied, since the settings system hears of it
          secretsStore.clearAll();
          // And what a restore kept that could neither be done nor undone, which the next start would put back
          forgetRestore(path.dirname(engine.admin.path));
          await startPacks(registry, stopPack, ears);
          await projections.catchUp();
        });
      });
    },
    /**
     * Another process emptied the stores (`apack db reset`): the rest of what a reset does here, once the packs have
     * stopped, whose last writes are refused rather than landing on the new data. Throws when another replacement landed
     * meanwhile, leaving the writes refused, for the caller to start over again
     */
    async replacedElsewhere() {
      const app = engine.admin.replacedElsewhere();
      const runs = history.engine.admin.replacedElsewhere();
      if (app === undefined && runs === undefined) return;
      await exclusive(() =>
        replaceData('tool', async () => {
          const adopted =
            (app === undefined || engine.admin.adoptReplacement(app))
            && (runs === undefined || history.engine.admin.adoptReplacement(runs));
          if (!adopted) throw new Error('Another process replaced the data again while this app started over');
          holdToRules(engine, registry.dataRules());
          // Their stored keys may have gone with it, and this process's store hears only its own changes
          secretsStore.changedElsewhere();
          await startPacks(registry, stopPack, ears);
          await projections.catchUp();
        }),
      );
    },
    exportBackup: (targetPath, { name, withRunHistory } = {}) =>
      alone('backed up', () =>
        exportDatabase(withRunHistory ? stores : { database: stores.database }, targetPath, {
          name,
          mediaPath: _getMediaPath(),
          appVersion: getAppVersion(),
          packs: registry.catalog.getSnapshot().packs.map(({ manifest }) => manifest),
        }),
      ),
    async importBackup(backupPath, options) {
      return exclusive(async () => {
        const rules = registry.dataRules();
        return importDatabase(stores, backupPath, _getMediaPath(), {
          ...options,
          ...demands(),
          withReplacement: (replace) =>
            replaceData('restore', async () => {
              try {
                return await replace();
              } catch (error) {
                // What was there before is back, and the packs go on with that. Where it isn't, the next start puts it back
                if (!isHalfRestored(resolveAppEnvironment().userDataDir)) await startPacks(registry, stopPack, ears);
                throw error;
              }
            }),
          accept: async ({ parts }) => {
            // The backup came with what its data was held to when it was made
            holdToRules(engine, rules);
            // What a restored history left running can't be running now
            if (parts.includes('runHistory')) history.service.stopActive();
            // As at a start of the app: what a pack left unfinished when the backup was made is settled, what is older than
            // the pack is brought up to it, and a pack that can't go on over what was restored is stopped
            await startPacks(registry, stopPack, ears);
            await projections.catchUp();
          },
        });
      });
    },
    inspectBackup: (folder) => inspectBackup(folder, demands()),
  };
}
