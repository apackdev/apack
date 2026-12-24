// What the applier does at the edges of the merge: an entity we wrote with no recorded parts, items two packs' content
// both identifies, content the pack has dropped, and an item the database refuses.
import { boundEars as ears, untypedWrite } from '@apackdev/sdk/ears';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dropAttribute, resetTestData, startTestRuntime, testPacks } from '../../src/testing/index.ts';
import {
  childContentKey,
  createFormatApplier,
  describeContentKey,
  driftedFieldParts,
  contentKeyPrefix,
} from '../../src/content/format-applier.ts';
import { _getMediaPath, applyRecord, importCompiledContent, type ApplyRecord, type ImportMode } from '../../src/utils/index.ts';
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

/** A pack's compiled memos entry: each record's contentHash is its version, as a changed source's would change */
function compiled(packId: string, records: Array<{ name: string; body?: string; version?: string; [field: string]: unknown }>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, packId, entries: [] }));
  const contentItems: ContentItem[] = records.map(({ version = 'v1', ...fields }) => ({
    entity: 'Memo',
    ...fields,
    contentHash: `${fields.name}-${version}`,
  }));
  fs.writeFileSync(path.join(dir, 'memos.content.json'), JSON.stringify({ records: contentItems }));
  return dir;
}

const applier = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'] });

/**
 * The same entry declaring `onUserEdit: 'offer'`: the user's edit is a decision to put to them rather than
 * their own writing. It is a second applier because the default is `theirs` and the default is what most
 * of these cases are about — what an offer adds is the record, never a different write.
 */
const offering = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'], onUserEdit: 'offer' });

/**
 * One run. With a record it is an **apply** — the three-way merge the app's boot runs; with none it is an
 * **import**, which is the user asking for the pack's data back and reads nothing of what we wrote before.
 */
const apply = (dir: string, record?: ApplyRecord, mode: ImportMode = 'replace-on-collision') =>
  applier.apply({ compiledDir: dir, mode, ...(record && { applied: record }), log: () => {} });

/** The same run for the offering entry */
const applyOffering = (dir: string, record?: ApplyRecord, mode: ImportMode = 'replace-on-collision') =>
  offering.apply({ compiledDir: dir, mode, ...(record && { applied: record }), log: () => {} });

/**
 * The record the next apply reads, from what the last one left: its entries with what the run wrote over
 * them and what it removed taken out.
 *
 * **This mirrors `appliedContent.record`** (`@apackdev/host/app-state`), which is the real merge and is covered
 * where it lives (`packages/host/tests/packs/runtime/loader.spec.ts`). Here it is a fixture, so that a case can
 * say "and then the next apply" without an app.
 */
const after = (previous: ApplyRecord): ApplyRecord => {
  const items = new Map(previous.before);
  for (const [key, item] of previous.written) items.set(key, item);
  for (const key of previous.removed) items.delete(key);
  return applyRecord(items);
};

describe('the applied content a run records', () => {
  /** One part per field the writer wrote, and nothing for a field it didn't set */
  it('records a part per field it wrote', () => {
    const record = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), record);

    const [[key, item]] = [...record.written];
    expect([...record.defined], 'the key the content declared is the key the entry is under').toEqual([key]);
    expect(Object.keys(item.parts).sort(), 'every field but the hash of the source it came from').toEqual(['body', 'name']);
    expect(item).toMatchObject({ entityType: 'Memo', contentHash: 'Intro-v1' });
    expect(
      Object.values(item.parts).every((hash) => /^[0-9a-f]{16}$/.test(hash)),
      'each part is a digest',
    ).toBe(true);
  });

  /**
   * **The part of the field the user changed moves, and no other.** This is what the entity's single digest
   * cannot say, and the reason for recording parts at all.
   */
  it('moves only the part of the field that changed', () => {
    const record = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), record);
    const item = [...record.written.values()][0];

    edit('Intro', { mood: 'mine' });

    expect(driftedFieldParts(item, memo('Intro').id)).toEqual(['mood']);
  });

  /** An item the apply left alone is not this run's to describe: its entry stays whatever the last run recorded */
  it('records nothing for an item it skipped', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), second);

    expect([...second.written.keys()], 'an unchanged item was written again').toEqual([]);
    expect([...second.defined], 'and the key is still one the content declares').toEqual([...first.defined]);
  });

  it('records nothing for an item it skipped as user-owned', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);
    dropAttribute(memo('Intro').id, 'contentHash');

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), second);

    expect([...second.written.keys()]).toEqual([]);
  });

  /**
   * **The conflict is the thing this subsystem exists to make visible**, so the run names it and the parts
   * that differ: `applyPacks` logs it, and Settings puts it to the user.
   */
  it('names an item with the user’s edit and a newer version, and the parts that differ', () => {
    const first = applyRecord();
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);
    edit('Intro', { mood: 'mine' });

    const second = after(first);
    const counts = applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', mood: 'calm', version: 'v2' }]), second);

    expect(counts).toEqual({ created: 0, updated: 0, skipped: 1 });
    expect(Object.fromEntries(second.offers)).toEqual({
      [[...first.defined][0]!]: { kind: 'update', parts: ['mood'], contentHash: 'Intro-v2' },
    });
    expect(memo('Intro').body, 'and nothing of the new version was written').toBe('Hello');
  });

  /**
   * **Under `theirs` the edit is the user's own writing, and nothing asks them about it.** The write is
   * identical either way — their version stays — so the only thing `onUserEdit` decides is whether a
   * decision is recorded for anyone to draw.
   */
  it('records no decision for a `theirs` entry the user edited', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);
    edit('Intro', { mood: 'mine' });

    const second = after(first);
    const counts = apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', mood: 'calm', version: 'v2' }]), second);

    expect(counts).toEqual({ created: 0, updated: 0, skipped: 1 });
    expect([...second.offers], 'theirs forever, and silent about it').toEqual([]);
    expect(memo('Intro').body).toBe('Hello');
  });

  /**
   * **An offer the user declined does not come back for that version.** `dismissed` holds the hash they were
   * shown, so a release that leaves this item alone is silent — and the next case is the other half, that a
   * release which does change it asks again.
   */
  it('does not offer a version the user has already declined, and offers the next one', () => {
    const first = applyRecord();
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);
    edit('Intro', { mood: 'mine' });
    const key = [...first.defined][0]!;

    const declined = after(first);
    declined.before.get(key)!.dismissed = 'Intro-v2';
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', mood: 'calm', version: 'v2' }]), declined);
    expect([...declined.offers], 'the version they declined').toEqual([]);

    const changedAgain = after(declined);
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello once more', mood: 'calm', version: 'v3' }]), changedAgain);
    expect([...changedAgain.offers.keys()], 'and the one after it').toEqual([key]);
  });

  /**
   * **A forced write puts back an entity the user threw away**, because the request is for the pack's item
   * and an item still in the trash is not one. Only `force` reaches a trashed entity at all: every other
   * path reads one as the user's deletion.
   */
  it('restores an entity the user trashed when the user asks for it back', () => {
    const first = applyRecord();
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);
    const id = memo('Intro').id;
    untypedWrite(id).trash();

    const counts = offering.apply({
      compiledDir: compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]),
      mode: 'replace-on-collision',
      force: true,
      applied: applyRecord(),
      log: () => {},
    });

    expect(counts).toEqual({ created: 0, updated: 1, skipped: 0 });
    expect(ears().getRow(id)?.['trashedAt' as never], 'out of the trash').toBeFalsy();
    expect(ears().getRow(id)?.['body' as never]).toBe('Hello again');
  });

  /**
   * **`force` is the one write over a row that the user changed**: they take a version they were offered, ask for
   * the shipped item back, or import the pack's items in place of theirs. No mode does that by itself.
   */
  it('writes the pack’s version over the user’s edit when the user asked for it', () => {
    const first = applyRecord();
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);
    edit('Intro', { mood: 'mine' });

    const forced = applyRecord();
    const counts = offering.apply({
      compiledDir: compiled('pack-a', [{ name: 'Intro', body: 'Hello again', mood: 'calm', version: 'v2' }]),
      mode: 'replace-on-collision',
      force: true,
      applied: forced,
      log: () => {},
    });

    expect(counts).toEqual({ created: 0, updated: 1, skipped: 0 });
    expect(memo('Intro')).toMatchObject({ body: 'Hello again', mood: 'calm' });
    expect([...forced.offers], 'and nothing is left to decide').toEqual([]);
  });

  /**
   * **One edited field doesn't freeze the item's other parts for good**, which is the whole of what the
   * record buys: the user's edit is kept, and the apply after the pack ships a version they have not touched
   * takes it.
   */
  it('takes a later version once the part the user changed is what the content now says', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);
    edit('Intro', { mood: 'mine' });

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello v2', mood: 'calm', version: 'v2' }]), second);
    // The user's value is now what the content ships, so nothing of ours is overwritten by taking it
    edit('Intro', { mood: 'calm' });

    const third = after(second);
    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello v3', mood: 'calm', version: 'v3' }]), third)).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
    });
    expect(memo('Intro').body).toBe('Hello v3');
  });
});

describe('a content key as something to show someone', () => {
  /**
   * **The subject is a key `childContentKey` built**, not a string written here: the two are one declaration,
   * and a change to the format that this reader did not follow shows up as a key rendered raw.
   */
  it('names the entry, the entity type and the identity of every level', () => {
    const root = `${contentKeyPrefix('some-pack')}memos`;
    const folder = childContentKey(root, { entity: 'Folder', name: 'To do: home' }, ['name', 'parent']);

    expect(describeContentKey(folder)).toBe('memos / Folder "To do: home"');
    expect(describeContentKey(childContentKey(folder, { entity: 'Memo', name: 'Shopping list' }, ['name', 'parent']))).toBe(
      'memos / Folder "To do: home" / Memo "Shopping list"',
    );
  });

  /** Its callers are diagnostics, so a segment it cannot take apart is shown rather than thrown over */
  it('shows a segment it cannot take apart, and never throws', () => {
    expect(describeContentKey('pack:notes/not-encoded')).toBe('notes / not-encoded');
    expect(describeContentKey('')).toBe('');
  });
});

describe('an entity the user deleted outright', () => {
  /**
   * **The entity is gone, so the record of what we wrote is all there is to go on.** A trashed entity still
   * carries its key and the writer finds it (`find` reads deleted entities); a destroyed one leaves nothing,
   * and without the record the writer cannot tell it from an item it has never written.
   */
  it('is not created again when the last apply wrote it', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);
    ears().write(memo('Intro').id).destroy();
    expect(memos('Intro'), 'a destroyed entity leaves nothing behind, which is the premise').toEqual([]);

    const counts = apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), after(first));

    expect(counts).toEqual({ created: 0, updated: 0, skipped: 1 });
    expect(memos('Intro')).toEqual([]);
  });

  /** And the key stays declared whatever the outcome was, or the removal pass would read it as dropped */
  it('stays in the keys this run declares', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);
    ears().write(memo('Intro').id).destroy();

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), second);

    expect([...second.defined]).toEqual([...first.defined]);
    expect([...second.removed], 'and it is not removed: the content still declares it').toEqual([]);
  });

  /**
   * **An import carrying no record creates it**, and so does the empty one that asking for a pack's data back starts
   * with (`importContent`). It is what makes the first case about the record rather than about the writer having stopped
   * creating entities.
   */
  it('is created again by an import that carries no record', () => {
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    ears().write(memo('Intro').id).destroy();

    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual({
      created: 1,
      updated: 0,
      skipped: 0,
    });
    expect(memo('Intro').body).toBe('Hello again');
  });

  /**
   * **`wipe-and-replace` is exempt**, and by name rather than by luck: it removes the entities itself and
   * then creates every item, so every key would be one "the user deleted" if the rule applied to it.
   */
  it('is created again by wipe-and-replace, which removed the entities itself', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);

    const counts = apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), after(first), 'wipe-and-replace');

    expect(counts).toMatchObject({ created: 1 });
    expect(memo('Intro').body).toBe('Hello again');
  });
});

// It is the user's for good, unless they ask for the pack's version
describe('a row with no stored contentHash', () => {
  it('is left alone, and stays so however its record changes', () => {
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    dropAttribute(memo('Intro').id, 'contentHash');

    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]))).toEqual({
      created: 0,
      updated: 0,
      skipped: 1,
    });
    expect(memo('Intro').body).toBe('Hello');
  });

  it('is not given one by later content, which would take it back from the user', () => {
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    dropAttribute(memo('Intro').id, 'contentHash');

    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]));
    expect(memo('Intro').contentHash).toBeUndefined();
  });
});

describe('an entity we wrote with no recorded parts', () => {
  /**
   * **It is written anew**, although the user may have changed it: nothing says whether they did. An import finds
   * it so, since it reads no record. What it writes is recorded, so the next apply can tell their edits.
   */
  it('is written once, and its edits are honoured from then on', () => {
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    const imported = applyRecord();

    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), imported)).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
    });
    expect(memo('Intro').body).toBe('Hello again');

    // The write recorded its parts, so the next apply can see an edit and leaves it alone
    edit('Intro', { body: 'mine' });
    const next = after(imported);
    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello a third time', version: 'v3' }]), next)).toEqual({
      created: 0,
      updated: 0,
      skipped: 1,
    });
    expect(memo('Intro').body).toBe('mine');
  });

  it('keeps the fields no apply set: there is no previous field list, so nothing is cleared', () => {
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));
    edit('Intro', { pinned: true });

    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello again', version: 'v2' }]), applyRecord());

    expect(memo('Intro')).toMatchObject({ body: 'Hello again', pinned: true });
  });

  it('is not written when it carries no hash of ours, since it is the user’s then', () => {
    ears().create('Memo' as EARS.Entity, { name: 'Intro', body: 'theirs' });

    expect(apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), applyRecord())).toEqual({ created: 0, updated: 0, skipped: 1 });
    expect(memo('Intro').body).toBe('theirs');
  });
});

describe('content the pack has dropped', () => {
  /** Ours while it is still ours: the item left the content, so the entity goes with it */
  it('is removed, and its entry with it', () => {
    const first = applyRecord();
    apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
      first,
    );
    const extraKey = [...first.written.keys()].find((key) => key.includes('Extra'))!;

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), second);

    expect(memos('Extra')).toEqual([]);
    expect([...second.removed]).toEqual([extraKey]);
    expect(after(second).before.has(extraKey), 'the entry is dropped, so nothing recomputes the removal').toBe(false);
  });

  /** Theirs once they have touched it: kept, and named so that they can decide */
  it('is kept and flagged when the user has edited it', () => {
    const first = applyRecord();
    apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
      first,
    );
    const extraKey = [...first.written.keys()].find((key) => key.includes('Extra'))!;
    edit('Extra', { body: 'mine' });

    const second = after(first);
    applyOffering(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), second);

    expect(memo('Extra').body).toBe('mine');
    expect(Object.fromEntries(second.offers)).toEqual({ [extraKey]: { kind: 'removed', parts: ['body'] } });
    expect([...second.removed]).toEqual([]);
  });

  /** An entity the user has already trashed stays trashed: destroying it would take their undo with it */
  it('leaves an entity the user had already trashed in the trash', () => {
    const first = applyRecord();
    apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
      first,
    );
    const extraKey = [...first.written.keys()].find((key) => key.includes('Extra'))!;
    const extraId = memo('Extra').id;
    untypedWrite(extraId).trash();

    const second = after(first);
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), second);

    expect(ears().query.withTrashed.ids(extraId).exists(), 'the trashed entity was destroyed').toBeTruthy();
    expect([...second.removed], 'and the entry goes, so nothing recomputes the removal').toEqual([extraKey]);
  });

  /**
   * **What a run was asked to write is a different question from what the pack declares.** An item left out
   * of a selection is one this run is not writing, not one the pack has dropped — so the keys come off the
   * compiled file rather than off the filtered set, and a per-key import cannot delete the rest of a pack's
   * content.
   */
  it('is not removed because a selection left it out', () => {
    const first = applyRecord();
    apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
      first,
    );

    const second = after(first);
    applier.apply({
      compiledDir: compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
      include: new Set(['Intro']),
      applied: second,
      log: () => {},
    });

    expect(memo('Extra').body, 'the unselected item was removed').toBe('Bye');
    expect([...second.removed]).toEqual([]);
  });

  /** And an import carries no record, so asking for a pack's data back never removes anything */
  it('is not removed by an import, which reads no record', () => {
    apply(
      compiled('pack-a', [
        { name: 'Intro', body: 'Hello' },
        { name: 'Extra', body: 'Bye' },
      ]),
    );

    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]));

    expect(memo('Extra').body).toBe('Bye');
  });

  /** A file that did not load said nothing, so there is no list to diff against */
  it('is not removed when the entry has no compiled file to read', () => {
    const first = applyRecord();
    apply(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), first);

    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-none-'));
    dirs.push(empty);
    fs.writeFileSync(path.join(empty, 'content.json'), JSON.stringify({ version: 1, packId: 'pack-a', entries: [] }));
    const second = after(first);
    apply(empty, second);

    expect(memo('Intro').body).toBe('Hello');
    expect([...second.removed]).toEqual([]);
  });
});

describe("two packs' records with the same entry key and identity", () => {
  it('write an entity each, and each pack updates only its own', () => {
    expect(apply(compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]))).toMatchObject({ created: 1 });
    expect(apply(compiled('pack-b', [{ name: 'Welcome', body: 'From B' }]))).toMatchObject({ created: 1 });
    expect(
      memos('Welcome')
        .map((row) => row.body)
        .sort(),
    ).toEqual(['From A', 'From B']);

    expect(apply(compiled('pack-b', [{ name: 'Welcome', body: 'From B, revised', version: 'v2' }]))).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
    });
    expect(apply(compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]))).toEqual({ created: 0, updated: 0, skipped: 1 });
    expect(
      memos('Welcome')
        .map((row) => row.body)
        .sort(),
    ).toEqual(['From A', 'From B, revised']);
  });

  it('refuses compiled content that names no pack', () => {
    const dir = compiled('pack-a', [{ name: 'Welcome', body: 'From A' }]);
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, entries: [] }));
    expect(() => apply(dir)).toThrow('packId');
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

  /** A pack's entry: one folder holding a memo per name, with the pack's own label on the folder */
  function tree(packId: string, memoNames: string[], entryKey = 'memos'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-tree-'));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, packId, entries: [] }));
    const records: ContentItem[] = [
      {
        entity: 'Folder',
        name: 'internal',
        label: packId,
        contentHash: `internal-${packId}`,
        children: memoNames.map((name) => ({ entity: 'Memo', name, body: `from ${packId}`, contentHash: `${name}-v1` })),
      },
    ];
    fs.writeFileSync(path.join(dir, `${entryKey}.content.json`), JSON.stringify({ records }));
    return dir;
  }

  /**
   * **A key the walk did not reach is still a key the content declares.** The walk stops at an item it is
   * leaving alone — the mode says to keep what is there, or the user deleted it — and a subtree read as
   * content the pack had dropped would be removed: exactly the subtree the walk was being careful of.
   *
   * `declare` walking the compiled file is what makes that impossible rather than guarded, so this and the
   * two below fire on an edit to *it*: have it skip `record.children`, or take the filtered `records`
   * instead of `file.records`, and all three fail.
   */
  it('is not removed because the walk stopped at the item above it', () => {
    const first = applyRecord();
    apply(tree('pack-a', ['welcome.md', 'guide.md']), first);

    const second = after(first);
    applier.apply({ compiledDir: tree('pack-a', ['welcome.md', 'guide.md']), mode: 'keep-existing', applied: second, log: () => {} });

    expect([...second.removed], 'a child under an item the mode skipped').toEqual([]);
    expect(second.defined, 'every key the content declares, whatever the walk did about it').toEqual(first.defined);
  });

  /**
   * **Removal follows the parent chain, so keeping an edited child keeps the entities above it.** Both the
   * folder and its memos leave the content, and the memo the user rewrote is theirs now — deleting the
   * folder it is in would take it with it.
   */
  it('is not removed while it holds an item the user edited', () => {
    const first = applyRecord();
    apply(tree('pack-a', ['welcome.md', 'guide.md']), first);
    const folderId = folders()[0].id;
    edit('guide.md', { body: 'mine' });

    const emptied = fs.mkdtempSync(path.join(os.tmpdir(), 'applier-chain-'));
    dirs.push(emptied);
    fs.writeFileSync(path.join(emptied, 'content.json'), JSON.stringify({ version: 1, packId: 'pack-a', entries: [] }));
    fs.writeFileSync(path.join(emptied, 'memos.content.json'), JSON.stringify({ records: [] }));
    const second = after(first);
    // The offering entry, so the one item that is kept is also named as a decision the user has to take
    applyOffering(emptied, second);

    expect(memo('guide.md').body, 'the item the user rewrote').toBe('mine');
    expect(ears().query.withTrashed.ids(folderId).exists(), 'the folder it is in went with the content').toBeTruthy();
    expect(contents(folders()[0]), "the sibling nobody touched is gone, and the edited one isn't").toEqual(['guide.md']);
    expect(
      [...second.offers.keys()].map((key) => key.includes('guide')),
      'the edited item is offered',
    ).toEqual([true]);
  });

  /** And the same for a subtree under an item the user threw away, which the walk also stops at */
  it('is not removed because the user trashed the item above it', () => {
    const first = applyRecord();
    apply(tree('pack-a', ['welcome.md', 'guide.md']), first);
    untypedWrite(folders()[0].id).trash();

    const second = after(first);
    apply(tree('pack-a', ['welcome.md', 'guide.md']), second);

    expect([...second.removed], 'a child under an item the user trashed').toEqual([]);
    expect(second.defined).toEqual(first.defined);
  });

  /** The same tree, with another label on its folder in a second version */
  function labeled(label: unknown): string {
    const dir = tree('pack-a', ['welcome.md', 'guide.md']);
    const file = path.join(dir, 'memos.content.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf-8')) as { records: ContentItem[] };
    Object.assign(data.records[0]!, { label, contentHash: 'internal-pack-a-v2' });
    fs.writeFileSync(file, JSON.stringify(data));
    return dir;
  }

  /**
   * And the same where the database refused the item above it, the branch with the worst failure mode of the
   * three: one wrong value would otherwise take that item's whole subtree with it.
   */
  it('is not removed because the item above it was refused', () => {
    const first = applyRecord();
    apply(tree('pack-a', ['welcome.md', 'guide.md']), first);

    const second = after(first);
    expect(apply(labeled(5), second)).toMatchObject({ errors: [expect.stringContaining('Folder "internal":')] });

    expect([...second.removed], "the folder's whole subtree went with the error").toEqual([]);
    expect(second.defined).toEqual(first.defined);
  });

  /** One beside its folder would be taken for the item from then on, and never be put where it belongs */
  it('gets no new item that it can’t hold', () => {
    const unlinked = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'], relKind: 'unheard_of' });

    expect(unlinked.apply({ compiledDir: tree('pack-a', ['welcome.md']), log: () => {} })).toMatchObject({ created: 1, skipped: 1 });
    expect(folders()).toHaveLength(1);
    expect(memos('welcome.md')).toEqual([]);
  });

  it("is each pack's own, so no pack writes into another's rows", () => {
    apply(tree('pack-a', ['welcome.md']));
    apply(tree('pack-b', ['theirs.md']));

    expect(folders().map((folder) => folder.label)).toEqual(['pack-a', 'pack-b']);
    expect(folders().map(contents)).toEqual([['welcome.md'], ['theirs.md']]);
  });

  it('is updated in place, with what is in it', () => {
    apply(tree('pack-a', ['welcome.md', 'guide.md']));

    expect(apply(labeled('renamed'))).toMatchObject({ updated: 1 });
    expect(folders()).toHaveLength(1);
    expect(folders()[0].label).toBe('renamed');
    expect(contents(folders()[0]!)).toEqual(['guide.md', 'welcome.md']);
  });
});

describe('wipe-and-replace', () => {
  const wipeImport = (dir: string) => applier.apply({ compiledDir: dir, mode: 'wipe-and-replace', log: () => {} });
  const folderNames = () =>
    ears()
      .query('Folder' as EARS.Entity)
      .pick(['name'])
      .map((row) => row.name as string)
      .sort();

  it("removes rows of every entity type the entry names, even types its records don't hold", () => {
    ears().create('Folder' as EARS.Entity, { name: 'old folder' });
    ears().create('Memo' as EARS.Entity, { name: 'old memo', body: 'mine' });

    // Only top-level memos: no Folder record, yet the entry names folders too
    expect(wipeImport(compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]))).toEqual({ created: 1, updated: 0, skipped: 0 });

    expect(folderNames()).toEqual([]);
    expect(memos('old memo')).toEqual([]);
    expect(memo('Intro')).toBeDefined();
  });

  it('wipes when the entry has no records', () => {
    ears().create('Memo' as EARS.Entity, { name: 'old memo', body: 'mine' });

    expect(wipeImport(compiled('pack-a', []))).toEqual({ created: 0, updated: 0, skipped: 0 });

    expect(memos('old memo')).toEqual([]);
  });

  it('removes them once, so that an entry keeps what the one before it wrote of the same type', () => {
    ears().create('Memo' as EARS.Entity, { name: 'old memo', body: 'mine' });
    const entry = (key: string) => createFormatApplier({ key, entities: ['Memo'], identity: ['name'] });
    testPacks.appliers.set('pack-a', [entry('memos'), entry('quick-memos')]);
    const dir = compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]);
    fs.writeFileSync(
      path.join(dir, 'quick-memos.content.json'),
      JSON.stringify({ records: [{ entity: 'Memo', name: 'Quick', body: 'Hi', contentHash: 'quick' }] }),
    );

    const added = { created: 1, updated: 0, skipped: 0 };
    expect(importCompiledContent({ compiledDir: dir, mode: 'wipe-and-replace' })).toEqual({ 'memos': added, 'quick-memos': added });
    expect(['old memo', 'Intro', 'Quick'].map((name) => memos(name).length)).toEqual([0, 1, 1]);
  });

  it("leaves entity types the entry doesn't name", () => {
    const memosOnly = createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name'] });
    ears().create('Folder' as EARS.Entity, { name: 'kept folder' });

    memosOnly.apply({ compiledDir: compiled('pack-a', [{ name: 'Intro', body: 'Hello' }]), mode: 'wipe-and-replace', log: () => {} });

    expect(folderNames()).toEqual(['kept folder']);
  });
});

describe('an item the database refuses', () => {
  const mediaApplier = createFormatApplier({ key: 'memos', entities: ['Memo'], identity: ['name'], media: true });
  const applyMedia = (dir: string, record: ApplyRecord) => mediaApplier.apply({ compiledDir: dir, applied: record, log: () => {} });
  /** A version of the memo that links a picture. Only a mood that is text can be stored */
  const pictured = (version: string, mood: unknown) => {
    const dir = compiled('demo', [{ name: 'Intro', body: `${version} ![pic](media/pic.png)`, mood, version }]);
    fs.mkdirSync(path.join(dir, 'media', 'memos'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', 'memos', 'pic.png'), 'PNG');
    return dir;
  };
  const refused = { created: 0, updated: 0, skipped: 1, errors: [expect.stringContaining('Memo "Intro":')] };

  it('leaves nothing of a new one, which the next apply makes', () => {
    const first = applyRecord();
    expect(applyMedia(pictured('v1', 5), first)).toEqual(refused);
    expect(memos('Intro')).toEqual([]);
    expect(fs.existsSync(_getMediaPath()) ? fs.readdirSync(_getMediaPath()) : []).toEqual([]);

    const second = after(first);
    expect(applyMedia(pictured('v2', 'calm'), second)).toEqual({ created: 1, updated: 0, skipped: 0 });
    const { id, body } = memo('Intro');
    expect(body).toBe(`v2 ![pic](media://${id}/pic.png)`);
    expect(fs.readdirSync(_getMediaPath())).toEqual([id]);
    expect(applyMedia(pictured('v2', 'calm'), after(second))).toEqual({ created: 0, updated: 0, skipped: 1 });
  });

  it('leaves one that is there as it was, and what is recorded of it, so that the next apply updates it', () => {
    const first = applyRecord();
    apply(compiled('demo', [{ name: 'Intro', body: 'Hello' }]), first);
    // The user's own, in a field the next version sets too
    edit('Intro', { mood: 'mine' });

    const second = after(first);
    expect(apply(compiled('demo', [{ name: 'Intro', body: 'Hello v2', mood: 5, version: 'v2' }]), second)).toEqual(refused);
    expect(memo('Intro')).toMatchObject({ body: 'Hello', mood: 'mine', contentHash: 'Intro-v1' });
    expect([...second.written]).toEqual([]);

    expect(apply(compiled('demo', [{ name: 'Intro', body: 'Hello v3', mood: 'calm', version: 'v3' }]), after(second))).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
    });
    expect(memo('Intro')).toMatchObject({ body: 'Hello v3', mood: 'calm', contentHash: 'Intro-v3' });
  });

  it('leaves one that the user threw away in the trash, although it was to come back', () => {
    apply(compiled('demo', [{ name: 'Intro', body: 'Hello' }]), applyRecord());
    const { id } = memo('Intro');
    untypedWrite(id).trash();

    const refusable = compiled('demo', [{ name: 'Intro', body: 'Hello v2', mood: 5, version: 'v2' }]);
    expect(applier.apply({ compiledDir: refusable, force: true, applied: applyRecord(), log: () => {} })).toEqual(refused);
    expect(memos('Intro')).toEqual([]);
    expect(ears().query.withTrashed.ids(id).exists()).toBe(true);
  });

  it('writes nothing of a version without a field the row needs', () => {
    const first = applyRecord();
    apply(compiled('demo', [{ name: 'Intro', body: 'Hello', mood: 'calm' }]), first);

    expect(apply(compiled('demo', [{ name: 'Intro', mood: 'glad', version: 'v2' }]), after(first))).toEqual(refused);
    expect(memo('Intro')).toMatchObject({ body: 'Hello', mood: 'calm', contentHash: 'Intro-v1' });
  });
});

describe('an item that says the id of its row and when it was made', () => {
  const written = { id: 'Memo-intro', createdAt: 1, updatedAt: 1, name: 'Intro' };

  it('is made so, and brought to its next version, which a row can be given neither of', () => {
    const first = applyRecord();
    expect(apply(compiled('demo', [{ ...written, body: 'Hello' }]), first)).toEqual({ created: 1, updated: 0, skipped: 0 });
    expect(memo('Intro')).toMatchObject({ ...written, body: 'Hello' });

    const next = compiled('demo', [{ ...written, body: 'Hello v2', version: 'v2' }]);
    expect(apply(next, after(first))).toEqual({ created: 0, updated: 1, skipped: 0 });
    expect(memo('Intro')).toMatchObject({ id: 'Memo-intro', createdAt: 1, body: 'Hello v2' });
  });

  it('isn’t the user’s for a time that the engine changes', () => {
    const record = applyRecord();
    apply(compiled('demo', [{ ...written, body: 'Hello' }]), record);
    edit('Intro', { pinned: true });
    expect(driftedFieldParts([...record.written.values()][0]!, memo('Intro').id)).toEqual([]);
  });
});

describe('a field a changed record no longer sets', () => {
  it('is dropped from the entity, and a field the apply never set is kept', () => {
    const first = applyRecord();
    apply(compiled('demo', [{ name: 'Intro', body: 'Hello', pinned: true }]), first);
    const second = after(first);
    expect(apply(compiled('demo', [{ name: 'Intro', body: 'Hello', version: 'v2' }]), second)).toEqual({
      created: 0,
      updated: 1,
      skipped: 0,
    });
    expect(memo('Intro').pinned).toBeUndefined();
    expect(Object.keys(second.written.get([...first.written.keys()][0])!.parts).sort()).toEqual(['body', 'name']);
  });
});

describe('media links that point outside the media folders', () => {
  it('are left as written, copying nothing in or out', () => {
    const mediaApplier = createFormatApplier({ key: 'memos', entities: ['Memo', 'Folder'], identity: ['name'], media: true });
    // `media/../memos/pic.png` reads a file inside the compiled media but would write beside the row's folder
    const dir = compiled('demo', [
      {
        name: 'Escape',
        body: 'A ![up](media/../../secret.txt) B ![link](media/linked.png) C ![side](media/../memos/pic.png) D ![ok](media/pic.png)',
      },
    ]);
    const mediaDir = path.join(dir, 'media', 'memos');
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, 'pic.png'), 'PNG');
    // Beside the compiled media, where `..` reaches, and a symlink out of it
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'SECRET');
    fs.symlinkSync(path.join(dir, 'secret.txt'), path.join(mediaDir, 'linked.png'));

    expect(mediaApplier.apply({ compiledDir: dir, mode: 'replace-on-collision', log: () => {} })).toEqual({
      created: 1,
      updated: 0,
      skipped: 0,
    });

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
