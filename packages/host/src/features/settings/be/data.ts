// What the app does with all of its data at once when it is asked to: empties it, backs it up, puts a backup in its place.
import os from 'node:os';
import path from 'node:path';
import type { CommandScope } from '@apackdev/sdk/framework';
import { _appData, AppDataBusyError, BackupExistsError, UnknownBackupDatabasesError } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { feedView, hostView } from '../../../views/index.ts';
import type { CommandsFor } from '../../commands.ts';
import type { DataAsks, DataWork } from '../asks.ts';

/** The folder a person wrote, `~` being their own. Nothing for one that isn't the whole path of a folder */
function folderAt(written: string): string | undefined {
  const folder = written.trim().replace(/^~(?=$|[/\\])/, () => os.homedir());
  return path.isAbsolute(folder) ? folder : undefined;
}
const NO_FOLDER = "Enter the folder's full path.";

type Refuse = CommandScope['refuse'];

/** What the service says it has not begun for, as the refusal of an ask */
function refusalOf(error: unknown, refuse: Refuse): Error | undefined {
  if (error instanceof AppDataBusyError) return refuse('busy', error.message);
  if (error instanceof BackupExistsError) return refuse('name', error.message);
  if (error instanceof UnknownBackupDatabasesError) return refuse('unknown-databases', error.message, { databases: error.databases });
  return undefined;
}

/**
 * The commands, and the view of what they do. The app keeps that, not the window that asked: a window that opens or comes
 * back meanwhile finds what goes on, and how it ended. So does one after a restore that the app itself didn't live through
 */
export function createDataFeature(undoneRestore?: { backup: string }) {
  let work: DataWork = undoneRestore
    ? {
        restore: {
          at: Date.now(),
          problem: `apack stopped before the backup in ${undoneRestore.backup} was restored. Your previous data was put back.`,
        },
      }
    : {};
  const followers = new Set<() => void>();
  const show = (next: DataWork) => {
    work = next;
    for (const follower of followers) follower();
  };

  async function shown<Result>(job: NonNullable<DataWork['doing']>, refuse: Refuse, run: () => Promise<Result>): Promise<Result> {
    if (work.doing) throw refuse('busy', 'Another backup, restore or reset is in progress. Wait for it to finish.');
    show({ ...work, doing: job, [job]: undefined });
    const end = (how?: { result: Result } | { problem: string }) =>
      show({ ...work, doing: undefined, [job]: how && { at: Date.now(), ...how } });
    try {
      const result = await run();
      end({ result });
      return result;
    } catch (error) {
      const refusal = refusalOf(error, refuse);
      end(refusal ? undefined : { problem: errorMessage(error) });
      throw refusal ?? error;
    }
  }

  const commands: CommandsFor<DataAsks> = {
    resetApp: {
      refuses: ['busy'],
      run: (_args, { refuse }) => shown('reset', refuse, () => _appData().reset()),
    },
    exportBackup: {
      refuses: ['busy', 'folder', 'name'],
      async run({ folder, name, withRunHistory }, { refuse }) {
        const target = folderAt(folder);
        if (!target) throw refuse('folder', NO_FOLDER);
        return shown('backup', refuse, () => _appData().exportBackup(target, { name: name?.trim(), withRunHistory }));
      },
    },
    importBackup: {
      refuses: ['busy', 'folder', 'unknown-databases'],
      async run({ folder, skipUnknownDatabases }, { refuse }) {
        const source = folderAt(folder);
        if (!source) throw refuse('folder', NO_FOLDER);
        return shown('restore', refuse, () => _appData().importBackup(source, { skipUnknownDatabases }));
      },
    },
  };

  return {
    commands,
    views: {
      dataWork: hostView(
        () => work,
        (follower) => {
          followers.add(follower);
          return () => followers.delete(follower);
        },
      ),
      /** Looks once, for each folder that is asked about: nothing tells of a change in it */
      backup: feedView<{ folder: string }>(({ folder }, { show, fail }) => {
        const source = folderAt(folder);
        void (source ? _appData().readBackupSummary(source) : Promise.resolve(null)).then(show, fail);
        return () => {};
      }),
    },
  };
}
