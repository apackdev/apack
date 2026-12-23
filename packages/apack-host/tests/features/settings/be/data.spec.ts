// What a window asks of all the app's data at once: that it is emptied, backed up, and replaced by a backup
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AppDataBusyError,
  BackupExistsError,
  UnknownBackupDatabasesError,
  type AppDataService,
  type BackupSummary,
  type RestoredBackup,
} from '@apackdev/sdk/services';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { runHostFeatures } from '../../host-features.ts';

const FOLDER = path.resolve('/backups');
const SUMMARY: BackupSummary = { timestamp: 1, databases: ['lmdb'], size: 10, hasMedia: false };
const RESTORED: RestoredBackup = { databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] };

const registry = createNativePackTestRegistry();
/** What the app does with its data in the running case, and what it was asked for */
let does: AppDataService;
let asked: unknown[][];
const noted =
  <K extends keyof AppDataService>(name: K) =>
  (...args: unknown[]) => {
    asked.push([name, ...args]);
    return (does[name] as (...args: unknown[]) => unknown)(...args);
  };
startTestRuntime({
  packs: registry,
  serviceOverrides: new Map([
    [
      'appData',
      {
        reset: noted('reset'),
        exportBackup: noted('exportBackup'),
        importBackup: noted('importBackup'),
        readBackupSummary: noted('readBackupSummary'),
      },
    ],
  ]),
});

let host: ReturnType<typeof runHostFeatures>;
/** What the systems were told, as `<ref> <event>`, among what a case notes itself */
let told: string[];
let stopHearing: () => void;

beforeEach(() => {
  does = {
    reset: async () => {},
    exportBackup: async (folder, { name = 'by the time' } = {}) => path.join(folder, name),
    importBackup: async () => RESTORED,
    readBackupSummary: async () => SUMMARY,
  };
  [asked, told] = [[], []];
  host = runHostFeatures(registry);
  registry.registerPack({ id: 'brain-pack', features: { brain: { designation: 'brain' } } });
  stopHearing = testRootEvents.onSystemSend(({ to, event }) => told.push(`${to} ${event.type}`));
});

afterEach(() => {
  stopHearing();
  host[Symbol.dispose]();
  if (registry.getPackRegistration('brain-pack')) registry.unregisterPack('brain-pack');
  expect(takeSystemErrors(), 'errors of the app, each expected by its case').toEqual([]);
});

const RESTARTED = 'brain-pack/brain RESTART_BRAIN';

/** What a window that looks at the folder is shown. Throws when it can't be looked at */
async function backupIn(folder: string): Promise<unknown> {
  const seen = host.follow('settings', 'backup', { folder });
  await expect.poll(() => seen.updates.length).toBe(1);
  seen.stop();
  return seen.last();
}

describe('emptying the app', () => {
  it('starts the brain over once it is done, where a pack plays it', async () => {
    does.reset = async () => void told.push('emptied');
    expect(await host.ask('settings', 'resetApp')).toEqual({ ok: true, value: undefined });
    expect(told).toEqual(['emptied', RESTARTED]);

    registry.unregisterPack('brain-pack');
    expect(await host.ask('settings', 'resetApp')).toEqual({ ok: true, value: undefined });
    expect(told).toEqual(['emptied', RESTARTED, 'emptied']);
  });

  it('says when it cannot be done now, and what went wrong when it broke', async () => {
    does.reset = async () => {
      throw new AppDataBusyError('A backup is being imported');
    };
    expect(await host.ask('settings', 'resetApp')).toEqual({ ok: false, failure: { kind: 'busy', message: 'A backup is being imported' } });
    expect(takeSystemErrors()).toEqual([]);

    does.reset = async () => {
      throw new Error('disk full');
    };
    expect(await host.ask('settings', 'resetApp')).toEqual({ ok: false, failure: { kind: 'failed', message: 'disk full' } });
    expect(takeSystemErrors()).toMatchObject([{ operation: 'resetApp', severity: 'diagnostic' }]);
    expect(told).toEqual([]);
  });
});

describe('the folder a person wrote', () => {
  it.each([
    [FOLDER, FOLDER],
    [`  ${FOLDER} `, FOLDER],
    ['~', os.homedir()],
    ['~/Backups', path.join(os.homedir(), 'Backups')],
    [path.join(FOLDER, '~', 'x'), path.join(FOLDER, '~', 'x')],
  ])('%j is %s, to back up into, to look at and to restore from', async (written, folder) => {
    expect(await host.ask('settings', 'exportBackup', { folder: written })).toEqual({ ok: true, value: path.join(folder, 'by the time') });
    expect(await host.ask('settings', 'importBackup', { folder: written })).toEqual({ ok: true, value: RESTORED });
    expect(await backupIn(written)).toEqual(SUMMARY);
    expect(asked.map(([name, at]) => [name, at])).toEqual([
      ['exportBackup', folder],
      ['importBackup', folder],
      ['readBackupSummary', folder],
    ]);
  });

  it.each(['', '   ', 'Backups', './Backups', '~someone/Backups'])('%j is none', async (written) => {
    const refused = { ok: false, failure: { kind: 'folder', message: 'Give the whole path of the folder.' } };
    expect(await host.ask('settings', 'exportBackup', { folder: written })).toEqual(refused);
    expect(await host.ask('settings', 'importBackup', { folder: written })).toEqual(refused);
    expect(await backupIn(written)).toBeNull();
    expect(asked).toEqual([]);
    expect(told).toEqual([]);
  });
});

describe('a backup', () => {
  it('is made under the name given, with the history of the runs when that is wanted', async () => {
    expect(await host.ask('settings', 'exportBackup', { folder: FOLDER, name: ' weekly ', withRunHistory: true })).toEqual({
      ok: true,
      value: path.join(FOLDER, 'weekly'),
    });
    expect(asked).toEqual([['exportBackup', FOLDER, { name: 'weekly', withRunHistory: true }]]);
    expect(told, 'nothing changed').toEqual([]);
  });

  it('is refused by its name when there is something of that name', async () => {
    const taken = new BackupExistsError(path.join(FOLDER, 'weekly'));
    does.exportBackup = async () => {
      throw taken;
    };
    expect(await host.ask('settings', 'exportBackup', { folder: FOLDER, name: 'weekly' })).toEqual({
      ok: false,
      failure: { kind: 'name', message: taken.message },
    });
  });

  it('that breaks off is a fault of the app', async () => {
    does.exportBackup = async () => {
      throw new Error('disk full');
    };
    expect(await host.ask('settings', 'exportBackup', { folder: FOLDER })).toEqual({
      ok: false,
      failure: { kind: 'failed', message: 'disk full' },
    });
    expect(takeSystemErrors()).toMatchObject([{ operation: 'exportBackup', severity: 'diagnostic' }]);
  });
});

describe('restoring', () => {
  it('answers what came back, and starts the brain over once it has', async () => {
    const restored: RestoredBackup = {
      databases: ['lmdb'],
      missingDatabases: ['runHistory'],
      unknownEntityTypes: [{ type: 'Bookmark', count: 3, pack: 'Bookmarks' }],
    };
    does.importBackup = async () => {
      told.push('restored');
      return restored;
    };
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER })).toEqual({ ok: true, value: restored });
    expect(told).toEqual(['restored', RESTARTED]);
  });

  it('asks before it leaves out what this apack has no store for, naming it, and then does', async () => {
    does.importBackup = async (_folder, { skipUnknownDatabases } = {}) => {
      if (!skipUnknownDatabases) throw new UnknownBackupDatabasesError(['searchIndex']);
      return RESTORED;
    };
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER })).toEqual({
      ok: false,
      failure: { kind: 'unknown-databases', message: expect.stringContaining('searchIndex'), databases: ['searchIndex'] },
    });
    expect(told).toEqual([]);
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER, skipUnknownDatabases: true })).toEqual({
      ok: true,
      value: RESTORED,
    });
    expect(told).toEqual([RESTARTED]);
  });

  it('says when it cannot be done now, and what went wrong when it broke, and leaves the brain be', async () => {
    does.importBackup = async () => {
      throw new AppDataBusyError('A pack is being installed');
    };
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER })).toEqual({
      ok: false,
      failure: { kind: 'busy', message: 'A pack is being installed' },
    });
    expect(takeSystemErrors()).toEqual([]);

    does.importBackup = async () => {
      throw new Error("isn't a backup");
    };
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER })).toEqual({
      ok: false,
      failure: { kind: 'failed', message: "isn't a backup" },
    });
    expect(takeSystemErrors()).toMatchObject([{ operation: 'importBackup' }]);
    expect(told).toEqual([]);
  });
});

describe('what is being done with the data', () => {
  /** Something the case ends itself, with what it is told to end with */
  const underWay = <T>() => {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    return { run: () => promise, resolve, reject };
  };
  const BUSY = {
    ok: false,
    failure: { kind: 'busy', message: 'Something else is being done with the app’s data. Wait for it to finish.' },
  };

  it('is shown to every window, also one that opens meanwhile, and after that how it ended', async () => {
    const backup = underWay<string>();
    does.exportBackup = backup.run;
    const before = host.follow('settings', 'dataWork');
    const asking = host.ask('settings', 'exportBackup', { folder: FOLDER });
    const meanwhile = host.follow('settings', 'dataWork');
    await expect.poll(() => meanwhile.updates.length).toBe(1);
    expect([before.last(), meanwhile.last()]).toEqual([{ doing: 'backup' }, { doing: 'backup' }]);

    backup.resolve('/backups/weekly');
    await asking;
    const ended = { backup: { at: expect.any(Number), result: '/backups/weekly' } };
    expect([before.last(), meanwhile.last()]).toEqual([ended, ended]);
    const after = host.follow('settings', 'dataWork');
    await expect.poll(() => after.updates.length).toBe(1);
    expect(after.last()).toEqual(ended);
  });

  it('is one thing at a time', async () => {
    const restore = underWay<RestoredBackup>();
    does.importBackup = restore.run;
    const restoring = host.ask('settings', 'importBackup', { folder: FOLDER });
    await expect.poll(() => asked.length).toBe(1);
    expect(await host.ask('settings', 'exportBackup', { folder: FOLDER })).toEqual(BUSY);
    expect(await host.ask('settings', 'importBackup', { folder: FOLDER })).toEqual(BUSY);
    expect(await host.ask('settings', 'resetApp')).toEqual(BUSY);
    expect(asked.map(([name]) => name)).toEqual(['importBackup']);

    restore.resolve(RESTORED);
    await restoring;
    expect(await host.ask('settings', 'resetApp')).toMatchObject({ ok: true });
  });

  it('ends with the problem where it broke, until it is done again', async () => {
    const work = host.follow('settings', 'dataWork');
    does.reset = does.importBackup = async () => {
      throw new Error('disk full');
    };
    await host.ask('settings', 'resetApp');
    await host.ask('settings', 'importBackup', { folder: FOLDER });
    expect(takeSystemErrors()).toHaveLength(2);
    const problem = { at: expect.any(Number), problem: 'disk full' };
    expect(work.last()).toEqual({ reset: problem, restore: problem });

    const again = underWay<RestoredBackup>();
    does.importBackup = again.run;
    const restoring = host.ask('settings', 'importBackup', { folder: FOLDER });
    await expect.poll(work.last).toEqual({ doing: 'restore', reset: problem });
    again.resolve(RESTORED);
    await restoring;
    expect(work.last()).toEqual({ reset: problem, restore: { at: expect.any(Number), result: RESTORED } });
  });

  it('has no end where it was refused before it began', async () => {
    const work = host.follow('settings', 'dataWork');
    does.exportBackup = async () => {
      throw new BackupExistsError(path.join(FOLDER, 'weekly'));
    };
    does.importBackup = async () => {
      throw new UnknownBackupDatabasesError(['searchIndex']);
    };
    await host.ask('settings', 'exportBackup', { folder: FOLDER });
    await host.ask('settings', 'importBackup', { folder: FOLDER });
    await host.ask('settings', 'exportBackup', { folder: 'Backups' });
    expect(work.last()).toEqual({});
  });
});

it('shows that a folder holds no backup, and why it cannot be looked at', async () => {
  does.readBackupSummary = async (folder) => {
    if (folder === FOLDER) throw new Error('not allowed');
    return null;
  };
  expect(await backupIn(path.join(FOLDER, 'other'))).toBeNull();
  await expect(backupIn(FOLDER)).rejects.toThrow('not allowed');
});
