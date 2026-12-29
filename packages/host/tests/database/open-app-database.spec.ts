// openAppDatabase: a data dir's database opened outside the app, from the installed packs' manifests, in the layout
// it was written in
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { entity, text } from '@apackdev/sdk/define';
import { openDatabase } from '@elmdb/ears/database';
import { _openTestDatabase } from '@apackdev/sdk/testing';
import { _bindEars, boundEars, untypedQuery, type EARS } from '@apackdev/sdk/ears';
import { _appDataPaths, _appDirOf } from '@apackdev/sdk/utils';
import { openAppDatabase, openDatabaseStore } from '../../src/database/open.ts';
import { findAppDataPaths } from '../../src/database/layout.ts';
import { readInstalledSchema } from '../../src/database/schema.ts';
import { testPack } from '@apackdev/host/testing';
import { dataDirWithPacks, installed, packStoring, removeTempDirs, schemaContext, tempDir, writeData } from './fixtures.ts';

/** Writes a manifest to a file of its own, as `--schema-from` may name one */
function writeManifest(file: string, manifest: object): string {
  fs.writeFileSync(file, JSON.stringify(manifest));
  return file;
}

afterEach(removeTempDirs);

const id = (name: string) => name as EARS.EntityId;
const quiet = { log: () => {} };

describe('readInstalledSchema', () => {
  it("takes entity types from every enabled pack's own manifest, the app's own packs included", () => {
    const dir = dataDirWithPacks([
      { id: 'bookmarks', entities: ['Bookmark'] },
      { id: 'listed', entities: ['Pin'], enabled: true },
      { id: 'off', entities: ['Hidden'], enabled: false },
    ]);
    const schema = readInstalledSchema(schemaContext(dir));
    const { entities, relations } = schema.dataRules();
    expect(Object.keys(entities)).toEqual(expect.arrayContaining(['Note', 'Trace', 'Bookmark', 'Pin', 'AppState']));
    expect(entities).not.toHaveProperty('Hidden');
    expect(Object.keys(relations)).toEqual(['cites']);
    expect(schema.earsNames().relKinds.CITES).toBe('cites');
    expect(schema.packs).toEqual([{ id: 'bookmarks' }, { id: 'core' }, { id: 'listed' }]);
  });

  // Reported rather than thrown, for a tool whose job is looking at a data dir something is already wrong with,
  // and the caller decides: the dir still opens and every row is still reachable by id — what is lost is naming a
  // pack's entity type in a query
  it("knows only the app's own types for a data dir with no packs installed", () => {
    const dir = tempDir('host-database-');
    const schema = readInstalledSchema(schemaContext(dir));
    expect(schema.packs).toEqual([]);
    expect(schema.degraded, 'reported, because a caller about to write needs to know').toMatch(/has no packs installed .*--schema-from/s);
    const { entities } = schema.dataRules();
    expect(entities, "the app's own types are still known").toHaveProperty('AppState');
    expect(entities, "a pack's are not").not.toHaveProperty('Bookmark');
  });

  // A flag that does nothing and says nothing is worse than one that errors, so a typo is refused though the dir's own packs
  // are all there
  it('reads what --schema-from names even when it adds nothing, and refuses a manifest that is none', () => {
    const dir = dataDirWithPacks();
    expect(() => readInstalledSchema(schemaContext(dir), { schemaFrom: '/nope/x.json' })).toThrow(
      'No pack, folder of packs or manifest at /nope/x.json',
    );
    const file = path.join(dir, 'spare.json');
    expect(readInstalledSchema(schemaContext(dir), { schemaFrom: writeManifest(file, packStoring('spare')) }).notes).toEqual([]);
    writeManifest(file, { id: 'spare' });
    expect(() => readInstalledSchema(schemaContext(dir), { schemaFrom: file })).toThrow(file);
  });

  // The manifest a caller names stands in for the packs the data dir doesn't have
  it('reads the entity types from a manifest --schema-from names', () => {
    const dir = tempDir('host-database-');
    const schemaFrom = writeManifest(path.join(dir, 'named.json'), packStoring('named', 'Bookmark'));
    const schema = readInstalledSchema(schemaContext(dir), { schemaFrom });
    expect(schema.dataRules().entities).toHaveProperty('Bookmark');
  });
});

describe('findAppDataPaths', () => {
  it('refuses a data dir with no database', async () => {
    const dir = dataDirWithPacks();
    expect(() => findAppDataPaths(dir)).toThrow(`No apack database in ${dir}`);
  });

  // The stores live under `appDir`, not beside Chromium's files: a database anywhere else in the data dir is none of
  // the app's, and a dir that holds only such a one reads as empty
  it('does not read the layout the app wrote before it had a directory of its own', async () => {
    const dir = dataDirWithPacks();
    // Spelled out rather than derived: a helper that knows the layout couldn't name a place it doesn't have
    fs.mkdirSync(path.join(dir, 'ears-db'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.data', 'ears-db'), { recursive: true });
    expect(() => findAppDataPaths(dir)).toThrow(`No apack database in ${dir}`);
  });
});

describe('openAppDatabase', () => {
  /**
   * The firing case for the refusal, and the reason it exists rather than a warning. With an incomplete schema
   * the engine does not know `Note` is an entity type, so `create('Note')` and `query.of('Note')` are refused one call
   * at a time, part way through whatever the tool was writing. A read of the same dir is fine and is the whole
   * point of the fallback.
   */
  // A dir whose packs were removed still holds their rows — uninstalling deletes a directory, not rows — so
  // "no pack installed" is a schema that cannot be written against, however true it is about the directory
  it('writes a data dir whose packs were removed by the schema the app declared, which the report lacks', async () => {
    const dir = dataDirWithPacks();
    writeData(dir);
    fs.rmSync(path.join(_appDirOf(dir), 'packs'), { recursive: true });

    const db = await openAppDatabase({ env: 'test', userDataDir: dir, ...quiet });
    try {
      expect(db.schema.packs).toEqual([]);
      expect(db.schema.dataRules().entities).not.toHaveProperty('Note');
      // The database still declares Note, as the app last did
      expect(db.ears.create('Note', { title: 'written' })).toMatch(/^Note-/);
    } finally {
      db.close();
    }
  });

  it('refuses a writable open of a database that holds no schema, and allows a read', async () => {
    const dir = tempDir('host-database-');
    openDatabase({ path: _appDataPaths(dir).database }).close();
    await expect(openAppDatabase({ env: 'test', userDataDir: dir, ...quiet })).rejects.toThrow(
      /holds no schema yet: start apack on it once/,
    );
    const db = await openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet });
    db.close();
  });

  // The escape hatch the refusal names, so the message is not a dead end
  it('takes the schema a caller names, and then writes', async () => {
    const dir = dataDirWithPacks();
    writeData(dir);
    fs.rmSync(path.join(_appDirOf(dir), 'packs'), { recursive: true });
    const schemaFrom = writeManifest(path.join(dir, 'core.json'), packStoring('core', 'Note'));

    const db = await openAppDatabase({ env: 'test', userDataDir: dir, schemaFrom, ...quiet });
    try {
      expect(db.schema.degraded).toBeUndefined();
      expect(db.ears.create('Note', { title: 'new' })).toMatch(/^Note-/);
    } finally {
      db.close();
    }
  });

  it('has the installed packs’ rows and links, and is the data that is bound until it closes', async () => {
    const dir = dataDirWithPacks();
    writeData(dir, (ears) => {
      ears.create('Note', { id: id('Note-2'), title: 'other' });
      ears.create('Note', { id: id('Note-1'), title: 'kept' });
      ears.link(id('Note-1'), 'cites', id('Note-2'));
    });

    const db = await openAppDatabase({ env: 'test', userDataDir: dir, ...quiet });
    expect(boundEars()).toBe(db.ears);
    expect(db.paths).toEqual(_appDataPaths(dir));
    expect(untypedQuery.of('Note').ids()).toEqual(['Note-2', 'Note-1']);
    expect(untypedQuery.ids(id('Note-1')).out('cites').ids()).toEqual(['Note-2']);
    db.close();

    const db2 = await openAppDatabase({ env: 'test', userDataDir: dir, ...quiet });
    expect(db2.ears.getField(id('Note-1'), 'title')).toBe('kept');
    // An entity type creates an entity
    const created = db2.ears.create('Note', { title: 'new' });
    expect(created).toMatch(/^Note-/);
    db2.close();
    expect(() => boundEars()).toThrow();

    const again = await openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet });
    expect(again.ears.getField(created, 'title')).toBe('new');
    again.close();
  });

  it("starts a new row with its type's defaults, as the app does, and refuses one without a field that has none", async () => {
    const dir = tempDir('host-database-');
    const Card = entity({ title: text(), size: text({ default: 'small' }) });
    installed(dir, testPack({ id: 'cards', features: { cards: { entities: { Card } } } }).manifest);
    writeData(dir);

    using db = await openAppDatabase({ env: 'test', userDataDir: dir, ...quiet });
    expect(db.ears.get(db.ears.create('Card', { title: 'One' }))).toMatchObject({ title: 'One', size: 'small' });
    expect(() => db.ears.create('Card')).toThrow('a row of it always has "title"');
  });

  it('refuses writes when read-only, and leaves the files as they were', async () => {
    const dir = dataDirWithPacks();
    writeData(dir, (ears) => ears.create('Note', { id: id('Note-1'), title: 'kept' }));
    const db = await openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet });
    expect(() => db.ears.update(id('Note-1'), { title: 'changed' })).toThrow(expect.objectContaining({ code: 'READ_ONLY' }));
    db.close();
    const again = await openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet });
    expect(again.ears.getField(id('Note-1'), 'title')).toBe('kept');
    again.close();
  });

  // A copy of the files of an app that has them open is what a kill leaves of them: the last of the data is in the journal alone
  it('reads all that an app had written that was killed, in a folder that takes no write', async () => {
    const running = dataDirWithPacks();
    using store = openDatabaseStore({ path: _appDataPaths(running).database, schema: readInstalledSchema(schemaContext(running)) });
    for (let n = 0; n < 200; n += 1) store.ears.create('Note', { title: `Note ${n}` });
    const dir = path.join(tempDir('host-database-'), 'killed');
    fs.cpSync(running, dir, { recursive: true });
    const { database } = _appDataPaths(dir);
    const files = [database, ...fs.readdirSync(database).map((name) => path.join(database, name))];
    for (const file of files) fs.chmodSync(file, 0o500);
    try {
      using db = await openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet });
      expect(db.ears.query.of('Note').count()).toBe(200);
    } finally {
      for (const file of files) fs.chmodSync(file, 0o700);
    }
  });

  it('puts back the engine that was installed before, however it ends', async () => {
    const dir = dataDirWithPacks();
    writeData(dir, (ears) => ears.create('Note', { id: id('Note-1'), title: 'kept' }));
    // A process that already has an engine: the app, or a test file that started a runtime
    const { ears: outer } = _openTestDatabase({ entityTypes: ['Note'] });
    _bindEars(outer);
    try {
      const db = await openAppDatabase({ env: 'test', userDataDir: dir, ...quiet });
      expect(boundEars()).toBe(db.ears);
      db.close();
      expect(boundEars()).toBe(outer);

      // And an open that fails installs nothing at all, rather than leaving this process without an engine
      const broken = dataDirWithPacks();
      await expect(openAppDatabase({ env: 'test', userDataDir: broken, ...quiet })).rejects.toThrow();
      expect(boundEars()).toBe(outer);
    } finally {
      _bindEars(undefined);
    }
  });

  it('opens nothing where the data dir has no database', async () => {
    const dir = dataDirWithPacks();
    await expect(openAppDatabase({ env: 'test', userDataDir: dir, readOnly: true, ...quiet })).rejects.toThrow('No apack database');
    expect(fs.existsSync(path.join(dir, '.data'))).toBe(false);
  });
});
