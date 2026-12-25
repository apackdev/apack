// How a pack's items become rows and what becomes of them from version to version: what the pack still writes, what is the
// user's by now, what an import does, and an item that the database refuses.
import { boundEars as ears, untypedWrite } from '@apackdev/sdk/ears';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dropAttribute, resetTestData, startTestRuntime, testPacks } from '../../src/testing/index.ts';
import { createFormatApplier } from '../../src/content/format-applier.ts';
import { _getMediaPath, applyRecord, importCompiledContent, type ApplyContext, type ImportMode } from '../../src/utils/index.ts';
import type { ContentItem } from '../../src/content/item-types.ts';
import type { EARS } from '../../src/types/entities.ts';
import { defineEars, type UntypedSchema } from '@elmdb/ears';

type Memo = { id: EARS.EntityId; name: string; body: string; pinned?: boolean; mood?: string; contentHash?: string };
type Folder = { id: EARS.EntityId; name: string; label?: string; contentKey?: string };
/** The fixture's entities, typed by their shapes as a pack's facade types its own */
const typed = defineEars<UntypedSchema & { shapes: { Memo: Memo; Folder: Folder }; names: 'Memo' | 'Folder' }>(ears);
const memos = (name: string) => typed.query('Memo').where('name', name).pickAll();
const memo = (name: string) => memos(name)[0];
const edit = (name: string, fields: Partial<Memo>) => ears().write(memo(name).id).setMany(fields);
const isStored = (id: EARS.EntityId) => ears().query.withTrashed.ids(id).exists();

const dirs: string[] = [];
let dataDir: string;
beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-data-'));
  process.env.APACK_ENV ??= 'test';
  process.env.APACK_USER_DATA_DIR ??= dataDir;
  const text = { type: 'string', optional: true } as const;
  startTestRuntime({
    entityTypes: ['Memo', 'Folder'],
    relationKinds: ['contains'],
    // What the database refuses: a memo without a body, and a mood or a label that is no text
    rowRules: { Memo: { required: ['body'], fields: { mood: text } }, Folder: { required: [], fields: { label: text } } },
  });
});
beforeEach(() => resetTestData());
afterAll(() => {
  for (const dir of [...dirs, dataDir]) fs.rmSync(dir, { recursive: true, force: true });
});

/** The content folder of a pack, with these items in its one entry, or without its file */
function contentFolder(packId: string, records?: ContentItem[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, packId, entries: [] }));
  if (records) fs.writeFileSync(path.join(dir, 'memos.content.json'), JSON.stringify({ records }));
  return dir;
}

type MemoItem = { name: string; body?: string; version?: string; [field: string]: unknown };
/** One version of a pack's memos. A memo's hash follows its `version`, as a real one's follows its source */
const compiled = (packId: string, records: MemoItem[]): string =>
  contentFolder(
    packId,
    records.map(({ version = 'v1', ...fields }) => ({ entity: 'Memo', ...fields, contentHash: `${fields.name}-${version}` })),
  );

const applier = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'] });

/**
 * The app over one version of a pack after another: each apply is given what is recorded of those before it, as
 * `appliedContent` of `@apackdev/host/app-state` keeps it
 */
function followed(writes = applier) {
  let run = applyRecord();
  return {
    apply(dir: string, options: Partial<ApplyContext> = {}) {
      const known = new Map([...run.before, ...run.written]);
      for (const key of run.removed) known.delete(key);
      run = applyRecord(known);
      return writes.apply({ compiledDir: dir, applied: run, log: () => {}, ...options });
    },
    /** What the last apply knew and did */
    get run() {
      return run;
    },
  };
}

const importing = (dir: string, mode: ImportMode) => applier.apply({ compiledDir: dir, mode, log: () => {} });

/** The content of a pack with two entries whose items are memos: these, and a quick one */
function ofTwoEntries(records: MemoItem[]): string {
  const entry = (key: string) => createFormatApplier({ key, entities: ['Memo'], identity: ['name'] });
  testPacks.appliers.set('pack-a', [entry('memos'), entry('quick-memos')]);
  const dir = compiled('pack-a', records);
  const quick = { entity: 'Memo', name: 'Quick', body: 'Hi', contentHash: 'quick' };
  fs.writeFileSync(path.join(dir, 'quick-memos.content.json'), JSON.stringify({ records: [quick] }));
  return dir;
}

const created = { created: 1, updated: 0, skipped: 0 };
const updated = { created: 0, updated: 1, skipped: 0 };
const skipped = { created: 0, updated: 0, skipped: 1 };

describe('an item from version to version', () => {
  it('is made, left alone while it is the same, and brought to what the pack ships then', () => {
    const app = followed();
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual(created);
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual(skipped);
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual(updated);
    expect(memos('Intro')).toHaveLength(1);
    expect(memo('Intro').body).toBe('Hello again');
  });

  it('stays as the user changed it, until that is what the pack ships', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]));
    edit('Intro', { mood: 'glad' });

    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello v2', mood: 'calm', version: 'v2' }]))).toEqual(skipped);
    expect(memo('Intro')).toMatchObject({ body: 'Hello', mood: 'glad' });

    edit('Intro', { mood: 'calm' });
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello v3', mood: 'calm', version: 'v3' }]))).toEqual(updated);
    expect(memo('Intro')).toMatchObject({ body: 'Hello v3', mood: 'calm' });
  });

  it('is found under the name that the user gave it, and no other is made', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    edit('Intro', { name: 'My intro' });

    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual(skipped);
    expect(memos('Intro')).toEqual([]);
  });

  it('keeps a field that the pack never set, which is no change of the item', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    edit('Intro', { pinned: true });

    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual(updated);
    expect(memo('Intro')).toMatchObject({ body: 'Hello again', pinned: true });
  });

  it('loses a field that the pack no longer sets', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', pinned: true }]));

    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', version: 'v2' }]))).toEqual(updated);
    expect(memo('Intro').pinned).toBeUndefined();

    // From then on it is one that the pack never set
    edit('Intro', { pinned: true });
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', version: 'v3' }]))).toEqual(updated);
    expect(memo('Intro').pinned).toBe(true);
  });

  it('has the id that the pack gives it and the time it was made at, in every version', () => {
    const written = { id: 'Memo-intro', createdAt: 1, updatedAt: 1, name: 'Intro' };
    const app = followed();
    expect(app.apply(compiled('pack-a', [{ ...written, body: 'Hello' }]))).toEqual(created);
    expect(memo('Intro')).toMatchObject({ ...written, body: 'Hello' });

    // When the row was last changed is for the engine to say, and no change of the item
    edit('Intro', { pinned: true });
    expect(app.apply(compiled('pack-a', [{ ...written, body: 'Hello again', version: 'v2' }]))).toEqual(updated);
    expect(memo('Intro')).toMatchObject({ id: 'Memo-intro', createdAt: 1, body: 'Hello again' });
  });

  it('is written once more where nothing is recorded of it, and is the user’s to change from then on', () => {
    followed().apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    edit('Intro', { pinned: true });

    const app = followed();
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual(updated);
    expect(memo('Intro')).toMatchObject({ body: 'Hello again', pinned: true });

    edit('Intro', { body: 'mine' });
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello a third time', version: 'v3' }]))).toEqual(skipped);
    expect(memo('Intro').body).toBe('mine');
  });
});

describe('what is recorded of an item', () => {
  it('is what was written of it, with a hash for each field', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    const hash = expect.stringMatching(/^[0-9a-f]{16}$/);
    expect([...app.run.written.values()]).toEqual([{ entityType: 'Memo', contentHash: 'Intro-v1', parts: { name: hash, body: hash } }]);
  });

  it('stays while the item is left alone, whoever’s it is', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    expect([...app.run.written.keys()]).toEqual([]);

    edit('Intro', { body: 'mine' });
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]));
    expect([...app.run.written.keys()]).toEqual([]);
    expect(app.run.before.size).toBe(1);
  });
});

describe('an item that the user deleted', () => {
  it('is not made again, whether it is gone for good or in the trash', () => {
    const app = followed();
    app.apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
    );
    const extra = memo('Extra').id;
    untypedWrite(memo('Intro').id).destroy();
    untypedWrite(extra).trash();

    const next = compiled('pack-a', [
      { name: 'Intro', body: 'Hello again', version: 'v2' },
      { name: 'Extra', body: 'Bye again', version: 'v2' },
    ]);
    expect(app.apply(next)).toEqual({ ...skipped, skipped: 2 });
    expect([...memos('Intro'), ...memos('Extra')]).toEqual([]);
    // The pack still has it, so what is recorded of it stays as well
    expect([...app.run.removed]).toEqual([]);
    expect(isStored(extra)).toBe(true);
  });

  it('comes back where the user imports it', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    untypedWrite(memo('Intro').id).destroy();

    expect(importing(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), 'keep-existing')).toEqual(created);
    expect(memo('Intro').body).toBe('Hello');
  });
});

describe('a row that no pack wrote', () => {
  it('is the user’s, and an item of its name is neither written to it nor made beside it', () => {
    ears().create('Memo' as EARS.Entity, { name: 'Intro', body: 'theirs' });

    const app = followed();
    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual(skipped);
    expect([...app.run.written.keys()]).toEqual([]);
    expect(memos('Intro').map((row) => row.body)).toEqual(['theirs']);
  });

  it('is found although another pack has a row of that name before it', () => {
    followed().apply(compiled('pack-b', [{ id: 'Memo-a', name: 'Intro', body: 'Hello from b' }]));
    ears().create('Memo' as EARS.Entity, { id: 'Memo-b', name: 'Intro', body: 'theirs' });
    expect(memos('Intro').map(({ id }) => id)).toEqual(['Memo-a', 'Memo-b']);

    expect(followed().apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual(skipped);
    expect(memos('Intro')).toHaveLength(2);
  });

  it('is that of an item only where every field agrees that says which row it is', () => {
    ears().create('Memo' as EARS.Entity, { name: 'Intro', mood: 'glad', body: 'theirs' });
    const byMoodToo = createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name', 'mood'] });

    const items = ['calm', 'glad'].map((mood) => ({ name: 'Intro', mood, body: 'Hello' }));
    expect(followed(byMoodToo).apply(compiled('pack-a', items))).toEqual({ created: 1, updated: 0, skipped: 1 });
    expect(memos('Intro').map(({ mood, body }) => `${mood}: ${body}`)).toEqual(expect.arrayContaining(['calm: Hello', 'glad: theirs']));
    expect(memos('Intro')).toHaveLength(2);
  });

  it('is so in any folder, where the pack doesn’t tell its items apart by theirs', () => {
    const folder = ears()
      .create('Folder' as EARS.Entity, { name: 'mine' })
      .id();
    const own = ears()
      .create('Memo' as EARS.Entity, { name: 'Intro', body: 'theirs' })
      .id();
    untypedWrite(folder).link('contains', own);

    expect(followed().apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual(skipped);
    expect(memos('Intro').map((row) => row.body)).toEqual(['theirs']);
  });

  it('is also one whose hash was taken away, for good', () => {
    const app = followed();
    app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    dropAttribute(memo('Intro').id, 'contentHash');

    expect(app.apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual(skipped);
    expect(memo('Intro').body).toBe('Hello');
    expect(memo('Intro').contentHash).toBeUndefined();
  });
});

describe('an import', () => {
  /** The memos of a first version, one of them changed by the user, one in the trash and one of their own */
  function lived() {
    followed().apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello', mood: 'calm' },
        { name: 'Extra', body: 'Bye' },
      ]),
    );
    edit('Intro', { mood: 'mine' });
    untypedWrite(memo('Extra').id).trash();
    ears().create('Memo' as EARS.Entity, { name: 'Own', body: 'theirs' });
  }
  const whole = (version: string) =>
    compiled('pack-a', [
      { name: 'Intro', body: 'Hello', mood: 'calm', version },
      { name: 'Extra', body: 'Bye', version },
      { name: 'Own', body: 'Hello', version },
      { name: 'New', body: 'Hello', version },
    ]);

  it('that keeps what is there makes only what is missing', () => {
    lived();
    expect(importing(whole('v2'), 'keep-existing')).toEqual({ created: 1, updated: 0, skipped: 3 });
    expect(memo('Intro').mood).toBe('mine');
    expect(memos('Extra')).toEqual([]);
    expect(memo('Own').body).toBe('theirs');
    expect(memo('New').body).toBe('Hello');
  });

  it.each(['v1', 'v2'])('that replaces what is there writes over what the user changed, threw away or made (%s)', (version) => {
    lived();
    expect(importing(whole(version), 'replace-on-collision')).toEqual({ created: 1, updated: 3, skipped: 0 });
    expect(memo('Intro').mood).toBe('calm');
    expect(memos('Extra')).toHaveLength(1);
    expect(memos('Own').map((row) => row.body)).toEqual(['Hello']);
  });

  it('deletes nothing that the pack no longer has', () => {
    lived();
    importing(compiled('pack-a', [{ name: 'New', body: 'Hello' }]), 'replace-on-collision');
    expect(memo('Intro').body).toBe('Hello');
  });
});

describe('an item that the pack no longer ships', () => {
  const both = () =>
    compiled('pack-a', [
      { name: 'Intro', body: 'Hello' },
      { name: 'Extra', body: 'Bye' },
    ]);
  const introOnly = () => compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]);

  it('is deleted, and so is what is recorded of it', () => {
    const app = followed();
    app.apply(both());
    app.apply(introOnly());
    expect(memos('Extra')).toEqual([]);
    expect([...app.run.removed]).toEqual([expect.stringContaining('Extra')]);

    app.apply(introOnly());
    expect(app.run.before.size).toBe(1);
  });

  it('is kept where the user has changed it', () => {
    const app = followed();
    app.apply(both());
    edit('Extra', { body: 'mine' });

    app.apply(introOnly());
    expect(memo('Extra').body).toBe('mine');
    expect([...app.run.removed]).toEqual([]);
  });

  it('stays in the trash where the user threw it there', () => {
    const app = followed();
    app.apply(both());
    const { id } = memo('Extra');
    untypedWrite(id).trash();

    app.apply(introOnly());
    expect(isStored(id)).toBe(true);
    expect([...app.run.removed]).toEqual([expect.stringContaining('Extra')]);
  });

  it('is none that was only not chosen, and none of an entry whose file is missing', () => {
    const app = followed();
    app.apply(both());

    app.apply(both(), { include: new Set(['Intro']) });
    app.apply(contentFolder('pack-a'));
    expect(memo('Intro').body).toBe('Hello');
    expect(memo('Extra').body).toBe('Bye');
  });

  it('is none that another entry of the pack ships', () => {
    const compiledDir = ofTwoEntries([{ name: 'Intro', body: 'Hello' }]);
    const first = applyRecord();
    importCompiledContent({ compiledDir, applied: first });
    const second = applyRecord(first.written);
    importCompiledContent({ compiledDir, applied: second });
    expect([...second.removed]).toEqual([]);
    expect(['Intro', 'Quick'].map((name) => memos(name).length)).toEqual([1, 1]);
  });
});

describe('two packs that ship an item of one name', () => {
  it('have a row each, and each changes its own', () => {
    const [a, b] = [followed(), followed()];
    expect(a.apply(compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]))).toEqual(created);
    expect(b.apply(compiled('pack-b', [{ name: 'Welcome', body: 'From B' }]))).toEqual(created);

    expect(b.apply(compiled('pack-b', [{ name: 'Welcome', body: 'From B, revised', version: 'v2' }]))).toEqual(updated);
    expect(a.apply(compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]))).toEqual(skipped);
    expect(
      memos('Welcome')
        .map((row) => row.body)
        .sort(),
    ).toEqual(['From A', 'From B, revised']);
  });

  it('need to be named: a content folder that doesn’t say whose it is is refused', () => {
    const dir = compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]);
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, entries: [] }));
    expect(() => followed().apply(dir)).toThrow('packId');
  });
});

describe('a folder of items', () => {
  const folders = () => typed.query('Folder').where('name', 'internal').pickAll();
  const contents = (folder: Folder) =>
    ears()
      .query.ids(folder.id)
      .out('contains', 'Memo' as EARS.Entity)
      .pick(['name'])
      .map((row) => row.name as string)
      .sort();

  /** A pack's one folder, with a memo for each name */
  const tree = (packId: string, memoNames: string[], folder: Partial<ContentItem> = {}): string =>
    contentFolder(packId, [
      {
        entity: 'Folder',
        name: 'internal',
        label: packId,
        contentHash: `internal-${packId}`,
        children: memoNames.map((name) => ({ entity: 'Memo', name, body: `from ${packId}`, contentHash: `${name}-v1` })),
        ...folder,
      },
    ]);
  /** The same two memos, with another label on their folder */
  const labeled = (label: unknown) => tree('pack-a', ['welcome.md', 'guide.md'], { label, contentHash: 'internal-pack-a-v2' });

  it('is brought to the next version in place, with what is in it', () => {
    const app = followed();
    app.apply(tree('pack-a', ['welcome.md', 'guide.md']));

    expect(app.apply(labeled('renamed'))).toMatchObject({ updated: 1 });
    expect(folders()).toHaveLength(1);
    expect(folders()[0].label).toBe('renamed');
    expect(contents(folders()[0])).toEqual(['guide.md', 'welcome.md']);
  });

  it('is each pack’s own, so that none writes into another’s', () => {
    followed().apply(tree('pack-a', ['welcome.md']));
    followed().apply(tree('pack-b', ['theirs.md']));

    expect(folders().map((folder) => folder.label)).toEqual(['pack-a', 'pack-b']);
    expect(folders().map(contents)).toEqual([['welcome.md'], ['theirs.md']]);
  });

  // The pack still ships what is in it, whatever stopped the apply above
  it.each([
    ['the import was to keep it', () => undefined, () => tree('pack-a', ['welcome.md', 'guide.md']), { mode: 'keep-existing' }],
    ['the user threw it away', () => untypedWrite(folders()[0].id).trash(), () => tree('pack-a', ['welcome.md', 'guide.md']), {}],
    ['the database refused its new version', () => undefined, () => labeled(5), {}],
  ] satisfies Array<[string, () => unknown, () => string, Partial<ApplyContext>]>)(
    'loses nothing of what is in it where %s',
    (_why, before, next, options) => {
      const app = followed();
      app.apply(tree('pack-a', ['welcome.md', 'guide.md']));
      before();
      app.apply(next(), options);

      expect([...app.run.removed]).toEqual([]);
      expect(memo('welcome.md').body).toBe('from pack-a');
      expect(memo('guide.md').body).toBe('from pack-a');
    },
  );

  // In the trash or gone there is no folder to put it in, and it would stand beside the others
  it.each([
    ['the user deleted it', () => untypedWrite(folders()[0].id).destroy(), {}],
    ['the user threw it away', () => untypedWrite(folders()[0].id).trash(), {}],
    ['an import keeps what is there', () => undefined, { mode: 'keep-existing' }],
  ] satisfies Array<[string, () => unknown, Partial<ApplyContext>]>)('gets nothing new where %s', (_why, before, options) => {
    const app = followed();
    app.apply(tree('pack-a', ['welcome.md']));
    before();
    app.apply(tree('pack-a', ['welcome.md', 'guide.md']), options);
    expect(memos('guide.md')).toEqual([]);
  });

  it('gets what is new in it, although its own hash is the same', () => {
    const app = followed();
    app.apply(tree('pack-a', ['welcome.md']));
    app.apply(tree('pack-a', ['welcome.md', 'guide.md']));
    expect(contents(folders()[0])).toEqual(['guide.md', 'welcome.md']);
  });

  it('that the user renamed keeps its name, and gets what is new', () => {
    const app = followed();
    app.apply(tree('pack-a', ['welcome.md']));
    ears().write(folders()[0].id).setMany({ name: 'My notes' });

    app.apply(tree('pack-a', ['welcome.md', 'guide.md'], { contentHash: 'internal-pack-a-v2' }));
    expect(folders()).toEqual([]);
    expect(contents(typed.query('Folder').where('name', 'My notes').pickAll()[0])).toEqual(['guide.md', 'welcome.md']);
  });

  describe('that an item is known by, beside its name', () => {
    const writes = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name', 'parent'] });
    const theirs = () =>
      ears()
        .create('Memo' as EARS.Entity, { name: 'welcome.md', body: 'theirs' })
        .id();

    it('has a memo of the pack’s although the user has one of its name elsewhere', () => {
      theirs();
      followed(writes).apply(tree('pack-a', ['welcome.md']));
      expect(contents(folders()[0])).toEqual(['welcome.md']);
      expect(
        memos('welcome.md')
          .map((row) => row.body)
          .sort(),
      ).toEqual(['from pack-a', 'theirs']);
    });

    it('has no other beside the user’s own there', () => {
      const folder = ears()
        .create('Folder' as EARS.Entity, { name: 'internal' })
        .id();
      untypedWrite(folder).link('contains', theirs());

      followed(writes).apply(tree('pack-a', ['welcome.md', 'guide.md']));
      expect(folders().map(contents)).toEqual([['guide.md', 'welcome.md']]);
      expect(memo('welcome.md').body).toBe('theirs');
    });
  });

  it('stays, although the pack dropped it, while it has something that the user changed', () => {
    const app = followed();
    app.apply(tree('pack-a', ['welcome.md', 'guide.md']));
    edit('guide.md', { body: 'mine' });

    app.apply(contentFolder('pack-a', []));
    expect(memo('guide.md').body).toBe('mine');
    expect(contents(folders()[0])).toEqual(['guide.md']);
  });

  /** One beside its folder would be taken for the item from then on, and never be put where it belongs */
  it('gets no new item that it can’t hold', () => {
    const unlinked = followed(
      createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'], relKind: 'unheard_of' }),
    );

    expect(unlinked.apply(tree('pack-a', ['welcome.md']))).toMatchObject({ created: 1, skipped: 1 });
    expect(folders()).toHaveLength(1);
    expect(memos('welcome.md')).toEqual([]);
  });
});

describe('an import that deletes everything first', () => {
  const folderNames = () =>
    ears()
      .query('Folder' as EARS.Entity)
      .pick(['name'])
      .map((row) => row.name as string);
  const seed = () => {
    ears().create('Folder' as EARS.Entity, { name: 'old folder' });
    ears().create('Memo' as EARS.Entity, { name: 'old memo', body: 'mine' });
  };

  it('deletes every row of the entry’s types, whoever made it, the types that it has no item of too', () => {
    seed();
    expect(importing(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), 'wipe-and-replace')).toEqual(created);
    expect(folderNames()).toEqual([]);
    expect(memos('old memo')).toEqual([]);
    expect(memo('Intro').body).toBe('Hello');
  });

  it('does so for an entry without items', () => {
    seed();
    expect(importing(compiled('pack-a', []), 'wipe-and-replace')).toEqual({ created: 0, updated: 0, skipped: 0 });
    expect(memos('old memo')).toEqual([]);
  });

  it('does so once, so that an entry keeps what the one before it wrote of the same type', () => {
    seed();
    const dir = ofTwoEntries([{ name: 'Intro', body: 'Hello' }]);
    expect(importCompiledContent({ compiledDir: dir, mode: 'wipe-and-replace' })).toEqual({ 'memos': created, 'quick-memos': created });
    expect(['old memo', 'Intro', 'Quick'].map((name) => memos(name).length)).toEqual([0, 1, 1]);
  });

  it('leaves the rows of other types', () => {
    seed();
    const memosOnly = createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name'] });
    memosOnly.apply({ compiledDir: compiled('pack-a', []), mode: 'wipe-and-replace', log: () => {} });
    expect(folderNames()).toEqual(['old folder']);
  });
});

describe('an item that the database refuses', () => {
  const refused = { ...skipped, errors: [expect.stringContaining('Memo "Intro":')] };

  it('leaves nothing of a new one, not its media either, and the next apply makes it', () => {
    /** A version of the memo that links a picture. Only a mood that is text can be stored */
    const pictured = (version: string, mood: unknown) => {
      const dir = compiled('demo', [{ name: 'Intro', body: `${version} ![pic](media/pic.png)`, mood, version }]);
      fs.mkdirSync(path.join(dir, 'media', 'memos'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'media', 'memos', 'pic.png'), 'PNG');
      return dir;
    };
    const app = followed(createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name'], media: true }));

    expect(app.apply(pictured('v1', 5))).toEqual(refused);
    expect(memos('Intro')).toEqual([]);
    expect(fs.existsSync(_getMediaPath()) ? fs.readdirSync(_getMediaPath()) : []).toEqual([]);

    expect(app.apply(pictured('v2', 'calm'))).toEqual(created);
    const { id, body } = memo('Intro');
    expect(body).toBe(`v2 ![pic](media://${id}/pic.png)`);
    expect(fs.readdirSync(_getMediaPath())).toEqual([id]);
    expect(app.apply(pictured('v2', 'calm'))).toEqual(skipped);
  });

  it('leaves one that is there as it was, and what is recorded of it, so that the next apply updates it', () => {
    const app = followed();
    app.apply(compiled('demo', [{ name: 'Intro', body: 'Hello' }]));
    // The user's own, in a field that the next version sets too
    edit('Intro', { mood: 'mine' });

    expect(app.apply(compiled('demo', [{ name: 'Intro', body: 'Hello v2', mood: 5, version: 'v2' }]))).toEqual(refused);
    expect(memo('Intro')).toMatchObject({ body: 'Hello', mood: 'mine', contentHash: 'Intro-v1' });
    expect([...app.run.written]).toEqual([]);

    expect(app.apply(compiled('demo', [{ name: 'Intro', body: 'Hello v3', mood: 'calm', version: 'v3' }]))).toEqual(updated);
    expect(memo('Intro')).toMatchObject({ body: 'Hello v3', mood: 'calm', contentHash: 'Intro-v3' });
  });

  it('leaves one that the user threw away in the trash, although it was to come back', () => {
    followed().apply(compiled('demo', [{ name: 'Intro', body: 'Hello' }]));
    const { id } = memo('Intro');
    untypedWrite(id).trash();

    const refusable = compiled('demo', [{ name: 'Intro', body: 'Hello v2', mood: 5, version: 'v2' }]);
    expect(importing(refusable, 'replace-on-collision')).toEqual(refused);
    expect(memos('Intro')).toEqual([]);
    expect(isStored(id)).toBe(true);
  });

  it('writes nothing of a version without a field that the row needs', () => {
    const app = followed();
    app.apply(compiled('demo', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]));

    expect(app.apply(compiled('demo', [{ name: 'Intro', mood: 'glad', version: 'v2' }]))).toEqual(refused);
    expect(memo('Intro')).toMatchObject({ body: 'Hello', mood: 'calm', contentHash: 'Intro-v1' });
  });
});

describe('a link to a file outside the pack’s media', () => {
  it('is left as it is, and nothing is copied in or out', () => {
    // `media/../memos/pic.png` reads a file inside the pack's media but would write beside the row's folder
    const dir = compiled('demo', [
      {
        name: 'Escape',
        body: 'A ![up](media/../../secret.txt) B ![link](media/linked.png) C ![side](media/../memos/pic.png) D ![ok](media/pic.png)',
      },
    ]);
    const mediaDir = path.join(dir, 'media', 'memos');
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, 'pic.png'), 'PNG');
    // Beside the pack's media, where `..` reaches, and a symlink out of it
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'SECRET');
    fs.symlinkSync(path.join(dir, 'secret.txt'), path.join(mediaDir, 'linked.png'));

    const withMedia = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'], media: true });
    expect(followed(withMedia).apply(dir)).toEqual(created);

    const { id, body } = memo('Escape');
    expect(body).toBe(
      `A ![up](media/../../secret.txt) B ![link](media/linked.png) C ![side](media/../memos/pic.png) D ![ok](media://${id}/pic.png)`,
    );
    expect(fs.readdirSync(path.join(_getMediaPath(), id))).toEqual(['pic.png']);
    // Where the `..` links would have been written
    expect(fs.existsSync(path.join(_getMediaPath(), 'memos'))).toBe(false);
    expect(fs.existsSync(path.join(_getMediaPath(), '..', 'secret.txt'))).toBe(false);
  });
});
