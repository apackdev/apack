import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { interruptedReplacementProblem, placePack, recoverStagingDirs, removePack } from '../../src/packs/staging.ts';
import { readInstalledPacks, writeInstalledPacks } from '../../src/packs/installed.ts';
import { stagingDirName } from '../../src/replace-dir.ts';

// Real profile and real placement. Interrupt only the named journal operation.
const fault = vi.hoisted(() => ({
  journal: '',
  failingDir: '',
  reading: false,
  beforeRemoval: false,
  afterRemoval: false,
  sync: false,
  writing: undefined as undefined | (() => number),
}));
vi.mock('node:fs', async (load) => {
  const actual = await load<typeof import('node:fs')>();
  return {
    ...actual,
    openSync: (file: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
      if (file === fault.failingDir) throw new Error('cannot sync the record directory');
      return actual.openSync(file, flags, mode);
    },
    writeSync: (fd: number, value: string | Buffer, offset: number, length: number) => {
      if (!fault.writing) return typeof value === 'string' ? actual.writeSync(fd, value) : actual.writeSync(fd, value, offset, length);
      const limit = fault.writing();
      const bytes = typeof value === 'string' ? Buffer.from(value) : value;
      return actual.writeSync(fd, bytes, offset ?? 0, Math.min(limit, length ?? bytes.length));
    },
    readFileSync: (file: string, encoding: BufferEncoding) => {
      if (fault.reading && file === fault.journal) throw Object.assign(new Error('journal unavailable'), { code: 'EIO' });
      return actual.readFileSync(file, encoding);
    },
    rmSync: (file: string, options?: fs.RmOptions) => {
      if (file === fault.journal && fault.beforeRemoval) throw new Error('cannot unlink');
      actual.rmSync(file, options);
      if (file === fault.journal && fault.afterRemoval) fault.sync = true;
    },
    fsyncSync: (fd: number) => {
      if (fault.sync) throw new Error('directory sync failed');
      actual.fsyncSync(fd);
    },
  };
});

const id = 'demo-pack';
let root: string, dir: string, dest: string, candidate: string, recordFile: string;
const before = [{ id, enabled: false, installedFrom: 'old/résumé' }];
const version = () => fs.readFileSync(path.join(dest, 'version'), 'utf8');
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'placement-faults-'));
  dir = path.join(root, 'packs');
  recordFile = path.join(root, 'installed-packs.json');
  dest = path.join(dir, id);
  candidate = path.join(dir, stagingDirName(id, 'installing'));
  fault.journal = path.join(dir, `.${id}.placing.json`);
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync(candidate);
  fs.writeFileSync(path.join(dest, 'version'), 'old');
  fs.writeFileSync(path.join(candidate, 'version'), 'new');
  expect(writeInstalledPacks(before, recordFile)).toBe(true);
});
afterEach(() => {
  fault.reading = fault.beforeRemoval = fault.afterRemoval = fault.sync = false;
  fault.writing = undefined;
  fault.failingDir = '';
  fs.rmSync(root, { force: true, recursive: true });
});

it('publishes the entire UTF-8 journal exclusively, even across short writes and concurrent recovery', () => {
  let observed = false;
  fault.writing = () => {
    if (!observed) {
      observed = true;
      expect(fs.existsSync(fault.journal)).toBe(false);
      expect(recoverStagingDirs(dir, { held: new Set([path.basename(candidate)]) })).toEqual({ removed: [], failed: [], restored: [] });
    }
    return 1;
  };
  placePack(dir, id, candidate, {
    recordFile,
    accept: () => {
      expect(JSON.parse(fs.readFileSync(fault.journal, 'utf8')).record.row).toEqual(before[0]);
      expect(() => removePack(dir, id)).toThrow('in progress');
    },
  });
  expect(observed).toBe(true);
  expect(fs.readdirSync(dir)).toEqual([id]);
});

it('stops before moving anything if the journal write makes no progress', () => {
  fault.writing = () => 0;
  expect(() => placePack(dir, id, candidate)).toThrow(/no progress/);
  expect(version()).toBe('old');
  expect(fs.readdirSync(dir).sort()).toEqual([path.basename(candidate), id].sort());
});

it('protects a retired incumbent across a journal read error, then restores it with its row once', () => {
  fault.beforeRemoval = true;
  expect(() =>
    placePack(dir, id, candidate, {
      recordFile,
      accept: () => {
        expect(writeInstalledPacks([{ id, enabled: true }], recordFile)).toBe(true);
      },
    }),
  ).toThrow('cannot unlink');
  fault.beforeRemoval = false;
  const files = fs.readdirSync(dir).sort();
  expect(files.some((name) => name.includes('.retired-'))).toBe(true);
  const unrelated = stagingDirName('another', 'retired');
  fs.mkdirSync(path.join(dir, unrelated));
  fault.reading = true;
  expect(recoverStagingDirs(dir)).toMatchObject({
    removed: [unrelated],
    failed: [{ name: path.basename(fault.journal), error: expect.stringContaining('journal unavailable') }],
  });
  fault.reading = false;
  expect(interruptedReplacementProblem(dest)).toBeDefined();
  expect(fs.readdirSync(dir).sort()).toEqual(files);
  expect(version()).toBe('new');
  expect(recoverStagingDirs(dir)).toMatchObject({ restored: [id], failed: [] });
  expect(version()).toBe('old');
  expect(readInstalledPacks(recordFile)).toEqual(before);
  expect(recoverStagingDirs(dir)).toEqual({ restored: [], removed: [], failed: [] });
});

it.each(['first install', 'replacement', 'removal'])(
  'reports an unconfirmed %s after journal unlink without promising rollback',
  (operation) => {
    if (operation === 'first install') fs.rmSync(dest, { recursive: true });
    fault.afterRemoval = true;
    expect(() => (operation === 'removal' ? removePack(dir, id) : placePack(dir, id, candidate))).toThrow(
      expect.objectContaining({
        code: 'NOT_DURABLE',
        removedPath: fault.journal,
        message: expect.stringContaining('may not survive a power loss'),
      }),
    );
    fault.sync = false;
    expect(fs.existsSync(fault.journal)).toBe(false);
    expect(recoverStagingDirs(dir)).toMatchObject({ restored: [], failed: [] });
    if (operation === 'removal') expect(fs.existsSync(dest)).toBe(false);
    else expect(version()).toBe('new');
  },
);

it('retries a rollback interrupted after restoring the incumbent without displacing it again', () => {
  fault.beforeRemoval = true;
  expect(() => placePack(dir, id, candidate)).toThrow('cannot unlink');
  expect(recoverStagingDirs(dir)).toMatchObject({ restored: [], failed: [{ name: path.basename(fault.journal) }] });
  expect(version()).toBe('old');
  fault.beforeRemoval = false;
  expect(recoverStagingDirs(dir)).toMatchObject({ restored: [id], failed: [] });
  expect(version()).toBe('old');
  expect(fs.readdirSync(dir)).toEqual([id]);
});

it.each([true, false])('reconfirms a visible row restoration before dropping the journal (had row %s)', (hadRow) => {
  if (!hadRow) fs.unlinkSync(recordFile);
  fault.beforeRemoval = true;
  expect(() =>
    placePack(dir, id, candidate, {
      recordFile,
      accept: () => {
        expect(writeInstalledPacks([{ id, enabled: true }], recordFile)).toBe(true);
      },
    }),
  ).toThrow('cannot unlink');
  fault.beforeRemoval = false;
  fault.failingDir = root;
  for (let attempt = 0; attempt < 2; ++attempt) {
    expect(recoverStagingDirs(dir)).toMatchObject({ restored: [], failed: [{ name: path.basename(fault.journal) }] });
    expect(fs.existsSync(fault.journal)).toBe(true);
    expect(readInstalledPacks(recordFile)).toEqual(hadRow ? before : []);
  }
  fault.failingDir = '';
  expect(recoverStagingDirs(dir)).toMatchObject({ restored: [id], failed: [] });
  expect(version()).toBe('old');
});
