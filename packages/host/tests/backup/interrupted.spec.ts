// A restore that is cut short: whatever step a process ends after, whoever opens the data next has all of what was there
// before, or all of the backup. The process that is killed is a real one, over real databases.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { _appDirOf } from '@apackdev/sdk/utils';
import { importDatabase, isHalfRestored, undoInterruptedRestore } from '../../src/backup/index.ts';
import { backUp, dataIn, openStores, quiet, writeData } from '../_support/restored-data.ts';

const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm')).href;
const KILLED = fileURLToPath(new URL('../_support/killed-while-restoring.ts', import.meta.url));
/** How many processes run at once */
const AT_ONCE = 6;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'interrupted-restore-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const dirIn = (parent: string) => fs.mkdtempSync(path.join(parent, 'case-'));

let current: string;
let backup: string;
let before: ReturnType<typeof dataIn>;
let after: ReturnType<typeof dataIn>;
beforeAll(async () => {
  current = dirIn(root);
  writeData(current, 'before');
  before = dataIn(current);
  const other = dirIn(root);
  writeData(other, 'backup');
  backup = await backUp(other, root);
  // The app writes to what it restored before it says that it did
  after = { ...dataIn(other), notes: ['accepted', 'backup'] };
});

const copyOf = (userDataDir: string): string => {
  const dir = dirIn(root);
  fs.cpSync(userDataDir, dir, { recursive: true });
  return dir;
};

type Doing = 'restore' | 'refuse' | 'undo';
const run = (what: Doing, dataDir: string, from: string, ...killedAfter: string[]) =>
  execFileWhileWorking(process.execPath, ['--conditions=@apackdev/source', '--import', TSX, KILLED, what, dataDir, from, ...killedAfter]);

/** The steps that it takes in a copy of `userDataDir` when nothing ends it */
async function stepsOf(what: Doing, userDataDir: string): Promise<string[]> {
  const { stdout } = await run(what, copyOf(userDataDir), backup);
  return JSON.parse(String(stdout)) as string[];
}

/** A copy of `userDataDir` as the process leaves it that is killed after this step */
async function killedAfter(step: string | number, what: Doing, userDataDir: string, from = backup): Promise<string> {
  const dir = copyOf(userDataDir);
  await expect(run(what, dir, from, String(step)), `it lived on after ${step}`).rejects.toMatchObject({ stdout: '', stderr: '' });
  return dir;
}

/** What the next start makes of each end after one of these steps, those from `first` on */
async function eachKilled(steps: string[], what: Doing, userDataDir: string, first = 0): Promise<[string, ReturnType<typeof nextStart>][]> {
  const found: [string, ReturnType<typeof nextStart>][] = [];
  for (let from = first; from < steps.length; from += AT_ONCE) {
    const some = steps.slice(from, from + AT_ONCE).map(async (_, index) => killedAfter(from + index + 1, what, userDataDir));
    found.push(
      ...(await Promise.all(some)).map((dir, index) => [steps[from + index]!, nextStart(dir)] as [string, ReturnType<typeof nextStart>]),
    );
  }
  return found;
}

/** What the next start makes of a data dir: whether it had to put anything back, and what is there then */
function nextStart(dir: string) {
  const isHalf = isHalfRestored(dir);
  const undone = undoInterruptedRestore(dir, () => {});
  expect(undone !== undefined).toBe(isHalf);
  expect(fs.readdirSync(_appDirOf(dir)), 'nothing of the restore is left').not.toContain('restore');
  return { isHalf, data: dataIn(dir) };
}

const RECORDED = 'write apack/restore/record.json';
const FORGOTTEN = 'delete apack/restore/record.json';

describe('a process that ends', () => {
  it('as it restores a backup leaves all of the old data until the restore counts, and all of the new from then on', async () => {
    const steps = await stepsOf('restore', current);
    const [recorded, forgotten] = [steps.indexOf(RECORDED), steps.indexOf(FORGOTTEN)];
    expect(steps.slice(recorded, forgotten)).toEqual([
      RECORDED,
      'replace apack/ears-db with apack/restore/incoming/database',
      'replace apack/run-history with apack/restore/incoming/runHistory',
      'move apack/media to apack/restore/previous/media',
      'move apack/restore/incoming/media to apack/media',
      'accept',
    ]);

    expect(await eachKilled(steps, 'restore', current)).toEqual(
      steps.map((step, index) => [step, { isHalf: index >= recorded && index < forgotten, data: index < forgotten ? before : after }]),
    );
  });

  it('as it undoes a restore that was refused leaves all of the old data', async () => {
    const steps = await stepsOf('refuse', current);
    const refused = steps.indexOf('accept') + 1;
    const undoing = steps.slice(refused);
    expect(undoing).toContain('move apack/restore/previous/media to apack/media');

    expect(await eachKilled(steps, 'refuse', current, refused)).toEqual(
      undoing.map((step, index) => [step, { isHalf: index < undoing.indexOf(FORGOTTEN), data: before }]),
    );
  });

  it('as it puts the old data back leaves the rest of it to the next one', async () => {
    const half = await killedAfter('accept', 'restore', current);
    expect(dataIn(half), 'the restore that was cut short had replaced everything').toEqual(after);
    const steps = await stepsOf('undo', half);
    expect(steps).toEqual(
      expect.arrayContaining([
        'delete some of apack/ears-db',
        'move apack/restore/previous/database to apack/ears-db',
        'move apack/restore/previous/runHistory to apack/run-history',
        'move apack/restore/previous/media to apack/media',
      ]),
    );

    expect(await eachKilled(steps, 'undo', half)).toEqual(
      steps.map((step, index) => [step, { isHalf: index < steps.indexOf(FORGOTTEN), data: before }]),
    );
  });
});

describe('the pictures of a restore that was cut short', () => {
  it('go when there were none before', async () => {
    const bare = dirIn(root);
    writeData(bare, 'before', { media: false });
    const half = await killedAfter('accept', 'restore', bare);
    expect(dataIn(half).media).toEqual(after.media);

    expect(nextStart(half)).toEqual({ isHalf: true, data: { ...before, media: {} } });
  });

  it('stay when the backup has none', async () => {
    const bare = dirIn(root);
    writeData(bare, 'backup', { media: false });
    const half = await killedAfter('accept', 'restore', current, await backUp(bare, bare));
    expect(dataIn(half)).toEqual({ ...after, media: before.media });

    expect(nextStart(half)).toEqual({ isHalf: true, data: before });
  });
});

describe('a restore that was cut short and can’t be undone', () => {
  const recordIn = (dir: string) => path.join(_appDirOf(dir), 'restore', 'record.json');
  let half: string;
  beforeAll(async () => {
    half = await killedAfter('accept', 'restore', current);
  });

  it.each([
    ['is broken', '{"backup":'],
    ['names a database that this app has none of', JSON.stringify({ backup: '/b', databases: ['database', 'code'], media: 'kept' })],
    ['says nothing of the pictures', JSON.stringify({ backup: '/b', databases: ['database'] })],
    ['is another file’s', '[]'],
  ])('leaves everything where it is when its record %s, and says where the old data is', (_, record) => {
    const dir = copyOf(half);
    fs.writeFileSync(recordIn(dir), record);

    const undo = () => undoInterruptedRestore(dir, () => {});
    expect(undo).toThrow(`${recordIn(dir)}, which says how to put your data back, can't be read`);
    expect(undo).toThrow(`To go on with the data as it is, move ${path.dirname(recordIn(dir))} somewhere else.`);

    expect(dataIn(dir)).toEqual(after);
    expect(fs.readdirSync(path.join(_appDirOf(dir), 'restore', 'previous')).sort()).toEqual(['database', 'media', 'runHistory']);
  });

  it('is tried again at the next start, which goes on where it stopped', () => {
    const dir = copyOf(half);
    const runs = path.join(_appDirOf(dir), 'restore', 'previous', 'runHistory');
    const elsewhere = path.join(dirIn(root), 'runs');
    fs.renameSync(runs, elsewhere);
    fs.rmSync(path.join(_appDirOf(dir), 'run-history'), { recursive: true });

    expect(() => undoInterruptedRestore(dir, () => {})).toThrow(/cut short, and your data from before couldn't be put back: Neither/);
    expect(isHalfRestored(dir)).toBe(true);

    fs.renameSync(elsewhere, runs);
    expect(nextStart(dir)).toEqual({ isHalf: true, data: before });
  });

  it('is over when all of the old data is where it was', () => {
    const dir = copyOf(current);
    fs.mkdirSync(path.dirname(recordIn(dir)));
    fs.writeFileSync(recordIn(dir), JSON.stringify({ backup, databases: ['database', 'runHistory'], media: 'replaced' }));

    expect(nextStart(dir)).toEqual({ isHalf: true, data: before });
  });

  it('keeps the next restore from beginning, which would lose the old data', async () => {
    const dir = copyOf(half);
    using data = openStores(dir);
    const replaceWith = vi.fn();
    const stores = { database: { ...data.stores.database, replaceWith } };

    await expect(importDatabase(stores, backup, data.media, { log: quiet })).rejects.toThrow('Start apack again, which puts it back');

    expect(replaceWith).not.toHaveBeenCalled();
    data.close();
    expect(nextStart(dir)).toEqual({ isHalf: true, data: before });
  });
});
