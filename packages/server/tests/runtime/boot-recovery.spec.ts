// What the API's boot makes of what a killed process left in the data dir. All of it is settled before any pack loads: the
// write lock gates the store opening, a restore that was cut short is undone just before that, and `prepareHostDataDirs`
// runs just after. A lock and a pack's placement are answered by a pid, which is why each carries a record of the boot it was
// written in. A restore is answered by its record alone, since whoever restores has the data dir for itself.
//
// The unit tests for these live in @apackdev/host. This one boots the real composition, where a wrong answer shows: with a
// lock taken for held the app doesn't start, with a pack's only copy taken for an update's leftovers it starts without
// the pack, and over data that is half a backup's it would write the rest.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { HOST } from '@apackdev/host/bus';
import { transact } from '@apackdev/sdk/ears';
import { _appDataPaths, _appDirOf } from '@apackdev/sdk/utils';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('boot-recovery');
let app: App | undefined;

/** A process id no process has any more */
async function exitedPid(): Promise<number> {
  const exited = execFileWhileWorking(process.execPath, ['-e', '']);
  await exited;
  return exited.child.pid!;
}

const packsDir = path.join(_appDirOf(dataDir), 'packs');
const placer = await exitedPid();
const stagingDir = `.demo-pack.previous-${placer}-a1b2c3d4`;
/** A previous build no journal names: nothing says whether it was replaced */
const unexplained = `.other-pack.previous-${await exitedPid()}-e5f6a7b8`;

/** Runs the app once, whose person then has this name */
async function runAs(name: string): Promise<void> {
  await using once = await startApp();
  transact(() => once.services.settings.set({ kind: 'app' }, ['personal', 'name'], name));
}

/** Leaves the data dir as a restore does that ends once it has replaced the database, and before the pictures */
async function leaveHalfRestored(): Promise<void> {
  const { database, media } = _appDataPaths(dataDir);
  const restore = path.join(_appDirOf(dataDir), 'restore');
  await runAs('Whose backup it is');
  const replaced = path.join(dataDir, 'of-the-backup');
  fs.cpSync(database, replaced, { recursive: true });
  await runAs('Ada');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'picture.png'), 'of Ada');
  fs.mkdirSync(path.join(restore, 'previous'), { recursive: true });
  fs.renameSync(database, path.join(restore, 'previous', 'database'));
  fs.renameSync(replaced, database);
  fs.writeFileSync(
    path.join(restore, 'record.json'),
    JSON.stringify({ backup: '/backups/weekly', databases: ['database'], media: 'replaced' }),
  );
}

beforeAll(async () => {
  await leaveHalfRestored();
  // A lock an `apack db` command left behind when it was killed outright — the one way out that releases
  // nothing. Its pid is gone, so nothing is changing the database.
  fs.mkdirSync(_appDirOf(dataDir), { recursive: true });
  fs.writeFileSync(
    path.join(_appDirOf(dataDir), 'db-write.lock'),
    JSON.stringify({
      pid: await exitedPid(),
      machine: os.hostname(),
      what: 'apack db import',
      since: new Date().toISOString(),
    }),
  );

  // An update interrupted between moving the old copy aside and placing the new one: `demo-pack` is gone,
  // the moved-aside copy is the only one left, and the placement's journal says so. This data dir has no
  // installed-packs record, as a fresh one does not, and as one whose record will not parse does not either.
  for (const [dir, id] of [
    [stagingDir, 'demo-pack'],
    [unexplained, 'other-pack'],
  ]) {
    fs.mkdirSync(path.join(packsDir, dir), { recursive: true });
    fs.writeFileSync(path.join(packsDir, dir, 'apack.json'), JSON.stringify({ id, name: id, version: '1.0.0' }));
  }
  fs.writeFileSync(
    path.join(packsDir, '.demo-pack.placing.json'),
    JSON.stringify({
      id: 'demo-pack',
      operation: 'place',
      candidate: `.demo-pack.installing-${placer}-0f1e2d3c`,
      previous: stagingDir,
      retired: `.demo-pack.retired-${placer}-4b5a6978`,
      writer: { pid: placer, machine: os.hostname(), since: new Date().toISOString() },
    }),
  );

  app = await startApp();
});

afterAll(() => app?.stop());

describe('the API boot, on what a killed process left behind', () => {
  it('starts on a lock whose holder is gone, instead of refusing until someone deletes the file', () => {
    // It got past assertNoDatabaseWriter: the store that gate stands in front of is open
    expect(fs.existsSync(path.join(_appDirOf(dataDir), 'ears-db'))).toBe(true);
  });

  it('puts back the data that a restore had begun to replace, and has the settings page say so', async () => {
    expect(app!.services.settings.getOverrides()).toMatchObject({ app: { personal: { name: 'Ada' } } });
    expect(fs.readFileSync(path.join(_appDataPaths(dataDir).media, 'picture.png'), 'utf8')).toBe('of Ada');
    expect(fs.readdirSync(_appDirOf(dataDir))).not.toContain('restore');

    const shown = await new Promise((resolve) => {
      const { stop } = app!.views.watch({ ref: HOST.settings, view: 'dataWork', args: {} }, (update) => {
        resolve(update);
        queueMicrotask(() => stop());
      });
    });
    expect(shown).toMatchObject({
      ok: true,
      value: { restore: { problem: expect.stringContaining('before the backup in /backups/weekly was restored') } },
    });
  });

  it("restores an interrupted update's only copy, with no record to say the pack is still wanted", () => {
    expect(fs.existsSync(path.join(packsDir, 'demo-pack', 'apack.json'))).toBe(true);
    expect(fs.readdirSync(packsDir).filter((name) => name.startsWith('.demo-pack'))).toEqual([]);
  });

  it('keeps a moved-aside copy no journal explains, rather than deleting what may be the only one', () => {
    expect(fs.existsSync(path.join(packsDir, unexplained, 'apack.json'))).toBe(true);
  });
});
