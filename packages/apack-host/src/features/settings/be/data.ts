// What the app does with all of its data at once when it is asked to: empties it, backs it up, puts a backup in its place.
import os from 'node:os';
import path from 'node:path';
import { AppDataBusyError, BackupExistsError, services, UnknownBackupDatabasesError } from '@apackdev/sdk/services';
import { feedView } from '../../../views/index.ts';
import type { CommandsFor } from '../../commands.ts';
import { restartBrain } from '../../restart-brain.ts';
import type { DataAsks } from '../asks.ts';

/** The folder a person wrote, `~` being their own. Nothing for one that isn't the whole path of a folder */
function folderAt(written: string): string | undefined {
  const folder = written.trim().replace(/^~(?=$|[/\\])/, () => os.homedir());
  return path.isAbsolute(folder) ? folder : undefined;
}
const NO_FOLDER = 'Give the whole path of the folder.';

export const dataCommands: CommandsFor<DataAsks> = {
  resetApp: {
    refuses: ['busy'],
    async run(_args, { refuse }) {
      try {
        await services.appData.reset();
      } catch (error) {
        if (error instanceof AppDataBusyError) throw refuse('busy', error.message);
        throw error;
      }
      // Every system hears that the data was replaced. The brain has runs to stop and flows to start besides
      restartBrain();
    },
  },
  exportBackup: {
    refuses: ['folder', 'name'],
    async run({ folder, name, withRunHistory }, { refuse }) {
      const target = folderAt(folder);
      if (!target) throw refuse('folder', NO_FOLDER);
      try {
        return await services.appData.exportBackup(target, { name: name?.trim(), withRunHistory });
      } catch (error) {
        if (error instanceof BackupExistsError) throw refuse('name', error.message);
        throw error;
      }
    },
  },
  importBackup: {
    refuses: ['folder', 'busy', 'unknown-databases'],
    async run({ folder, skipUnknownDatabases }, { refuse }) {
      const source = folderAt(folder);
      if (!source) throw refuse('folder', NO_FOLDER);
      let restored;
      try {
        restored = await services.appData.importBackup(source, { skipUnknownDatabases });
      } catch (error) {
        if (error instanceof AppDataBusyError) throw refuse('busy', error.message);
        if (error instanceof UnknownBackupDatabasesError) throw refuse('unknown-databases', error.message, { databases: error.databases });
        throw error;
      }
      restartBrain();
      return restored;
    },
  },
};

/** Looks once, for each folder that is asked about: nothing tells of a change in it */
export const backupView = feedView<{ folder: string }>(({ folder }, { show, fail }) => {
  const source = folderAt(folder);
  void (source ? services.appData.readBackupSummary(source) : Promise.resolve(null)).then(show, fail);
  return () => {};
});
