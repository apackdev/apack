// What a tool does to a database it opens without the installed packs: reads what is in it, and empties it
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EARS } from '@elmdb/ears';
import { openDatabase } from '@elmdb/ears/database';
import { emptyDatabase, inspectDatabase } from '../../src/database/open.ts';
import { openWithTypes, removeTempDirs, tempDir } from './fixtures.ts';

afterEach(removeTempDirs);

const NOTE = 'Note' as EARS.Entity;
const rowsIn = (dir: string) => inspectDatabase(dir, (ears) => ears.getSchemaStats().entities);

/** A database of two notes, one of them in the trash */
function twoNotes(): string {
  const dir = path.join(tempDir('empty-database-'), 'notes');
  const { database, engine } = openWithTypes(dir, [NOTE]);
  engine.create(NOTE, { id: 'Note-a' as EARS.EntityId });
  engine.create(NOTE, { id: 'Note-b' as EARS.EntityId });
  engine.write('Note-b' as EARS.EntityId).trash();
  database.close();
  return dir;
}

/** The same with bytes for its file that no database holds */
function unreadable(): string {
  const dir = twoNotes();
  fs.writeFileSync(path.join(dir, 'data.mdb'), Buffer.alloc(16384, 7));
  fs.rmSync(path.join(dir, 'lock.mdb'), { force: true });
  return dir;
}

describe('inspectDatabase', () => {
  it('reads what is there, the trash included', () => {
    expect(rowsIn(twoNotes())).toEqual({ found: { Note: 2 } });
  });

  it("says why files can't be read, or that there are none", () => {
    expect(rowsIn(unreadable())).toEqual({ unreadable: expect.stringContaining('data.mdb') });
    expect(rowsIn(tempDir('no-database-'))).toEqual({ unreadable: expect.stringContaining('No database at') });
  });

  it('throws what the reader throws', () => {
    expect(() =>
      inspectDatabase(twoNotes(), () => {
        throw new Error('of its own');
      }),
    ).toThrow('of its own');
  });
});

describe('emptyDatabase', () => {
  // An app that has it open goes on with both: the end-to-end spec of a reset beside one shows that
  it('leaves the files where they are, with the schema they hold', () => {
    const dir = twoNotes();
    const file = path.join(dir, 'data.mdb');
    const before = fs.statSync(file).ino;
    emptyDatabase(dir, { inUse: true });
    expect(rowsIn(dir)).toEqual({ found: {} });
    expect(fs.statSync(file).ino).toBe(before);
    const database = openDatabase({ path: dir, readOnly: true });
    expect(Object.keys(database.schema?.types ?? {})).toEqual([NOTE]);
    database.close();
  });

  it("deletes files that can't be read, but none that are in use", () => {
    const dir = unreadable();
    expect(() => emptyDatabase(dir, { inUse: true })).toThrow('data.mdb');
    expect(fs.existsSync(path.join(dir, 'data.mdb'))).toBe(true);
    emptyDatabase(dir, { inUse: false });
    expect(fs.existsSync(dir)).toBe(false);
  });
});
