// services.appData: reset, back up and restore the app's stored data
import * as fsp from 'node:fs/promises';
import type { ProjectionRunner } from '@apackdev/sdk/runtime';
import { AppDataBusyError, type AppDataService, type RunHistory, type SettingsAdmin } from '@apackdev/sdk/services';
import type { EarsDatabase, EarsEngine } from '@elmdb/ears';
import { databaseBackupStore, exportDatabase, readBackupSummary, importDatabase, type BackupStores } from '../backup/index.ts';
import { secretsStore } from '../secrets/index.ts';
import { _getMediaPath } from '@apackdev/sdk/utils';
import { getAppVersion } from '@apackdev/sdk/env';
import type { PackRegistry } from '../packs/registry.ts';
import { startPacks, type StopPack } from '../packs/runtime/start.ts';
import { shutDownPacks, untilEnded } from '../packs/runtime/stop.ts';
import { runAppMigrations, runPackMigrations } from '../migrations/index.ts';
import { createSettingsBackupValidator } from '../features/settings/be/backup.ts';

/**
 * `onReplaced` runs after either operation has rebuilt the world, and after a failed one too: a failed import has
 * already put back what was there. What it does with that is the caller's — replacing the data is this service's
 * job, and telling the app is not.
 */
export function createAppData({
  database,
  engine,
  history,
  registry,
  settings,
  stopPack,
  onReplaced,
  projections,
}: {
  database: EarsDatabase;
  /** The engine reading `database`, through which it is emptied and replaced, so the engine's watches hear of it */
  engine: EarsEngine;
  /** The run history and its database, which a backup copies and a reset empties with the app's */
  history: { service: RunHistory; database: EarsDatabase; engine: EarsEngine };
  registry: PackRegistry;
  settings: SettingsAdmin;
  stopPack: StopPack;
  onReplaced: () => void;
  /** The engine's projections, caught up once the data is replaced */
  projections: ProjectionRunner;
}): AppDataService & { replacedElsewhere(): Promise<void> } {
  const stores: BackupStores = { lmdb: databaseBackupStore(database, engine), runHistory: databaseBackupStore(history.database) };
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
      // whole-store operations (`engine.admin.clear()`, `adoptReplacement()`, `importDatabase()`) that
      // require no open EARS unit.
      await Promise.resolve();
      return await operation();
    });

  async function replaceData<T>(replace: () => Promise<T>): Promise<T> {
    try {
      return await settings.whileReplacingData(replace);
    } finally {
      onReplaced();
    }
  }

  return {
    // The app as a fresh boot leaves it: the media goes, the packs stop as when the app exits, the stores empty, then the
    // packs start as a boot starts them (onInit, migrations, content). Their systems keep running.
    async reset() {
      await exclusive(() =>
        replaceData(async () => {
          // Before the rest, since it is what may fail: the packs still run then, over data that is whole
          await fsp.rm(_getMediaPath(), { recursive: true, force: true, maxRetries: 5 });
          await untilEnded('the packs', shutDownPacks(registry.getLifecycleHooks()));
          // The engine reads the database, so emptying the database empties the engine, in one unit; its schema stays
          engine.admin.clear();
          history.database.reset();
          // Stored API keys go too, with their data keys, after the database is emptied, since the settings system hears of it
          secretsStore.clearAll();
          await startPacks(registry, stopPack, engine);
          await projections.catchUp();
        }),
      );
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
        replaceData(async () => {
          await untilEnded('the packs', shutDownPacks(registry.getLifecycleHooks()));
          const adopted =
            (app === undefined || engine.admin.adoptReplacement(app))
            && (runs === undefined || history.engine.admin.adoptReplacement(runs));
          if (!adopted) throw new Error('Another process replaced the data again while this app started over');
          // Their stored keys may have gone with it, and this process's store hears only its own changes
          secretsStore.changedElsewhere();
          await startPacks(registry, stopPack, engine);
          await projections.catchUp();
        }),
      );
    },
    exportBackup: (targetPath, { name, withRunHistory } = {}) =>
      alone('backed up', () =>
        exportDatabase(withRunHistory ? stores : { lmdb: stores.lmdb }, targetPath, {
          name,
          mediaPath: _getMediaPath(),
          appVersion: getAppVersion(),
          packs: registry.catalog.getSnapshot().packs.map(({ manifest }) => manifest),
        }),
      ),
    async importBackup(backupPath, options) {
      return exclusive(async () => {
        const entityTypes = registry.getRegisteredEntityTypes();
        const validate = createSettingsBackupValidator(registry.settingsCatalog());
        return importDatabase(stores, backupPath, _getMediaPath(), {
          ...options,
          entityTypes,
          validate,
          withReplacement: replaceData,
          accept: async () => {
            // What a restored history left running can't be running now
            history.service.stopActive();
            // Run declared versioned data changes after restore, before notifying consumers. As at a start, a pack of which
            // one failed doesn't go on over what was restored
            if (runAppMigrations(registry)) {
              for (const { packId, problem } of runPackMigrations(registry.packMigrationTargets('pack'))) await stopPack(packId, problem);
            }
            await projections.catchUp();
          },
        });
      });
    },
    readBackupSummary,
  };
}
