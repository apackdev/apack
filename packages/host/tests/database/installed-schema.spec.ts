// readInstalledSchema reads what the packs installed in a data dir store, from their manifests and with none of their code,
// and says which is wrong when one is
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import { entity, number, optional, text } from '@apackdev/sdk/define';
import { readInstalledSchema } from '../../src/database/schema.ts';
import { reseal, writeBuild } from '../../src/testing/builds.ts';
import { dataDirWithPacks, installed, packStoring, removeTempDirs, schemaContext, tempDir } from './fixtures.ts';

afterEach(removeTempDirs);

const schemaOf = (dir: string, schemaFrom?: string) => readInstalledSchema(schemaContext(dir), { schemaFrom });

describe('a data dir the schema can’t be read of', () => {
  it('has a pack whose manifest is none, which is named with its folder', () => {
    const dir = dataDirWithPacks([{ id: 'bookmarks', entities: ['Bookmark'] }]);
    const pack = path.join(schemaContext(dir).packsDir, 'bookmarks');
    fs.writeFileSync(path.join(pack, 'apack.json'), JSON.stringify({ ...packStoring('bookmarks'), features: 'none' }));
    reseal(pack);
    expect(() => schemaOf(dir)).toThrow(/bookmarks.*features/s);
  });

  it("has a record of its packs that can't be read, for a pack that is off would be taken in", () => {
    const dir = dataDirWithPacks([{ id: 'off', entities: ['Hidden'], enabled: false }]);
    const { installedPacksFile } = schemaContext(dir);
    expect(schemaOf(dir).dataRules().entities).not.toHaveProperty('Hidden');
    for (const [text, problem] of [
      ['not json', ''],
      ['{"packs":"nonsense"}', ': Invalid installed pack records'],
    ] as const) {
      fs.writeFileSync(installedPacksFile, text);
      expect(() => schemaOf(dir)).toThrow(`Cannot read ${installedPacksFile}${problem}`);
    }
  });

  it('has two packs that store the same, or number different things alike, which the app starts only one of', () => {
    const colliding = dataDirWithPacks([
      { id: 'a', entities: ['Shared'] },
      { id: 'b', entities: ['Shared'] },
    ]);
    expect(() => schemaOf(colliding)).toThrow(
      /^Pack "b" in .*packs.b: Entity type "Shared" is claimed by both "a\/stored" and "b\/stored"$/,
    );

    const numbered = dataDirWithPacks();
    for (const [id, name] of [
      ['a', 'Memo'],
      ['b', 'Member'],
    ] as const) {
      const memo = entity({ title: text() }, { shortCode: 'MEM' });
      installed(numbered, testPack({ id, features: { stored: { entities: { [name]: memo } } } }).manifest);
    }
    expect(() => schemaOf(numbered)).toThrow('Short code prefix "MEM" is claimed by both "a/stored" and "b/stored"');
  });
});

it('holds the rows of a pack’s entities to what the app holds them to', () => {
  const dir = dataDirWithPacks();
  const memo = entity({ title: text(), stars: number({ default: 0 }), body: optional(text()) }, { shortCode: 'MEM', indexed: ['stars'] });
  const pack = installed(dir, testPack({ id: 'memos', features: { stored: { entities: { Memo: memo } } } }).manifest);
  expect(fs.readdirSync(pack)).not.toContain('src');
  const schema = schemaOf(dir);
  expect(schema.earsNames().entities.Memo).toBe('Memo');
  expect(schema.dataRules().entities.Memo).toMatchObject({
    fields: { title: { type: 'string' }, stars: { type: 'number' }, body: { type: 'string', optional: true } },
    shortCode: 'MEM',
    indexes: ['stars'],
  });
  expect(schema.rowFacts.rulesOf('Memo')).toBe(schema.dataRules().entities.Memo);
  expect(schema.rowFacts.defaultsOf('Memo')).toEqual({ stars: 0 });
  expect(schema.rowFacts.rulesOf('Unknown')).toBeUndefined();
});

// `--schema-from` names a place, so one flag covers every pack behind it: a manifest, a pack's folder, or a folder of packs
describe('--schema-from', () => {
  const bookmarks = packStoring('bookmarks', 'Bookmark');
  const journal = packStoring('journal', 'Entry');

  it.each([
    ['a pack that is installed or packed', ''],
    ['a checkout’s pack, whose build is in dist', 'dist'],
  ])('reads %s', (_what, below) => {
    const from = path.join(tempDir('schema-from-'), 'a-pack');
    writeBuild(path.join(from, below), bookmarks);
    const schema = schemaOf(dataDirWithPacks(), from);
    expect(schema.dataRules().entities).toHaveProperty('Bookmark');
    expect(schema.packs.map(({ id }) => id)).toContain('bookmarks');
  });

  it('reads every pack in a folder of packs, with one flag', () => {
    const from = tempDir('schema-from-');
    for (const pack of [bookmarks, journal]) writeBuild(path.join(from, pack.id), pack);
    fs.writeFileSync(path.join(from, 'not-a-pack.txt'), 'ignored');

    const schema = schemaOf(dataDirWithPacks(), from);
    expect(schema.earsNames().entities).toMatchObject({ Bookmark: 'Bookmark', Entry: 'Entry' });
    expect(schema.packs.map(({ id }) => id).sort()).toEqual(['bookmarks', 'core', 'journal']);
  });

  // A pack's folder never holds packs, so the narrower reading is tried first and a pack whose own
  // subfolder happens to look like one is still read as itself
  it('reads a pack’s folder as one pack, not as a folder of them', () => {
    const from = path.join(tempDir('schema-from-'), 'outer');
    writeBuild(from, bookmarks);
    writeBuild(path.join(from, 'vendored'), journal);
    const { entities } = schemaOf(dataDirWithPacks(), from).dataRules();
    expect(entities).toHaveProperty('Bookmark');
    expect(entities).not.toHaveProperty('Entry');
  });

  it('refuses a path that names no pack, rather than adding nothing in silence', () => {
    const empty = tempDir('schema-from-');
    fs.writeFileSync(path.join(empty, 'readme.md'), 'no packs here');
    const dir = dataDirWithPacks();
    expect(() => schemaOf(dir, empty)).toThrow(`${empty} holds no pack: neither it nor any folder in it has an apack.json`);
    expect(() => schemaOf(dir, path.join(empty, 'gone'))).toThrow(`No pack, folder of packs or manifest at ${path.join(empty, 'gone')}`);
  });

  it('says so when the packs it names are installed already', () => {
    const dir = dataDirWithPacks();
    const from = tempDir('schema-from-');
    for (const pack of [packStoring('core', 'Note'), journal]) writeBuild(path.join(from, pack.id), pack);
    const schema = schemaOf(dir, from);
    expect(schema.notes).toEqual([`${dir} already has core installed, so --schema-from ${from} added journal.`]);
    expect(schema.dataRules().entities).toHaveProperty('Entry');
  });
});
