import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { databaseBackupStore, readBackup, importDatabase } from '@apackdev/host/backup';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { findDatabaseWriter, publishRunningApp, openDatabaseStore } from '@apackdev/host/database';
import { _factsOf } from '@apackdev/sdk/runtime/internals';
import { runHistoryAt } from '../_support/run-history.ts';
import { db } from '../../src/commands/db/index.ts';

const NOTES = { entities: { Note: {} }, relations: {} };

/** The database at `dir`, held to the notes these cases write and look for, as the pack installed there would hold it */
const notesAt = (dir: string, { readOnly = false } = {}) =>
  openDatabaseStore({
    path: dir,
    readOnly,
    schema: { dataRules: () => NOTES, rowFacts: _factsOf(NOTES) },
  });

it('creates an importable backup with media and run history, and refuses overwrite and nested destinations', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-backup-'));
  const source = path.join(root, 'source');
  const out = path.join(root, 'backup');
  const io = { out: vi.fn(), err: vi.fn() };
  try {
    const paths = _appDataPaths(source);
    const primary = notesAt(paths.database);
    primary.ears.create('Note', { id: 'Note-a' });
    primary.close();
    const history = runHistoryAt(paths.runHistory);
    history.put({ id: 'RunNode-a', rootId: 'RunNode-a', kind: 'flow', label: 'Run', status: 'completed', startedAt: 0 });
    history.close();
    fs.mkdirSync(paths.media, { recursive: true });
    fs.writeFileSync(path.join(paths.media, 'asset.txt'), 'media');
    await db(['backup', '--data-dir', source, '--out', out], io);
    expect(fs.statSync(out).mode & 0o777).toBe(0o700);
    expect(readBackup(out)).toMatchObject({ parts: ['database', 'runHistory', 'media'], missing: [] });
    expect(fs.readFileSync(path.join(out, 'media/asset.txt'), 'utf8')).toBe('media');
    const copy = notesAt(path.join(out, 'database'), { readOnly: true });
    expect(copy.ears.query.of('Note').ids()).toEqual(['Note-a']);
    copy.close();
    await db(['backup', 'verify', out, '--json'], io);
    expect(JSON.parse(io.out.mock.lastCall![0])).toMatchObject({ valid: true, path: out });
    const restored = _appDataPaths(path.join(root, 'restored'));
    const { engine, ears, close } = notesAt(restored.database);
    const runHistory = runHistoryAt(restored.runHistory);
    try {
      await importDatabase(
        { database: databaseBackupStore(engine), runHistory: databaseBackupStore(runHistory.engine) },
        out,
        restored.media,
        { log: { info: () => {}, warn: () => {} } },
      );
      expect(ears.query.of('Note').ids()).toEqual(['Note-a']);
      expect(runHistory.get('RunNode-a')).toMatchObject({ id: 'RunNode-a', status: 'completed' });
      expect(fs.readFileSync(path.join(restored.media, 'asset.txt'), 'utf8')).toBe('media');
    } finally {
      close();
      runHistory.close();
    }
    const running = publishRunningApp(source);
    try {
      await expect(db(['backup', '--data-dir', source, '--out', path.join(root, 'while-running')], io)).rejects.toThrow('Quit the app');
      expect(findDatabaseWriter(source)).toBeNull();
    } finally {
      running();
    }
    const raced = path.join(root, 'raced');
    const racingIo = {
      out: vi.fn(),
      err: (message: string) => {
        if (message.startsWith('Backup completed:')) {
          fs.mkdirSync(raced);
          fs.writeFileSync(path.join(raced, 'keep'), 'other writer');
        }
      },
    };
    await expect(db(['backup', '--data-dir', source, '--out', raced], racingIo)).rejects.toThrow();
    expect(fs.readFileSync(path.join(raced, 'keep'), 'utf8')).toBe('other writer');
    expect(fs.readdirSync(root).filter((name) => name.startsWith('.apack-backup-'))).toEqual([]);
    expect(findDatabaseWriter(source)).toBeNull();
    fs.renameSync(path.join(out, 'media'), path.join(out, 'lost-media'));
    await expect(db(['backup', 'verify', out], io)).rejects.toThrow('The backup was made with media, which it has no more');
    fs.renameSync(path.join(out, 'lost-media'), path.join(out, 'media'));
    const metadataPath = path.join(out, 'metadata.json');
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    fs.writeFileSync(metadataPath, JSON.stringify({ ...metadata, includesMedia: false }));
    fs.renameSync(path.join(out, 'media'), path.join(out, 'saved-media'));
    fs.writeFileSync(path.join(out, 'media'), 'invalid media file');
    await expect(db(['backup', 'verify', out], io)).rejects.toThrow("The backup's media isn't a folder");
    fs.rmSync(path.join(out, 'media'));
    fs.renameSync(path.join(out, 'saved-media'), path.join(out, 'media'));
    fs.writeFileSync(metadataPath, JSON.stringify(metadata));
    fs.rmSync(path.join(out, 'runHistory'), { recursive: true });
    io.out.mockClear();
    await expect(db(['backup', 'verify', out, '--json'], io)).rejects.toThrow('The backup was made with runHistory, which it has no more');
    expect(io.out).toHaveBeenCalledOnce();
    expect(JSON.parse(io.out.mock.lastCall![0])).toMatchObject({
      valid: false,
      path: out,
      error: 'The backup was made with runHistory, which it has no more',
    });
    expect(findDatabaseWriter(source)).toBeNull();
    await expect(db(['backup', '--data-dir', source, '--out', out], io)).rejects.toThrow('already exists');
    await expect(db(['backup', '--data-dir', source, '--out', path.join(source, 'nested')], io)).rejects.toThrow('outside');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
