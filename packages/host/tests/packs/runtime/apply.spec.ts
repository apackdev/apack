// The content of the packs, applied as the app starts and as a pack is installed: when it is, and what is remembered of it.
import './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { createFormatApplier } from '@apackdev/sdk/content';
import { contentFile, type ContentIndex } from '@apackdev/sdk/framework';
import { entity, text } from '@apackdev/sdk/define';
import { untypedQuery, untypedUpdate, destroy } from '@apackdev/sdk/ears';
import { _appDirOf, importCompiledContent, type ApplyRecord } from '@apackdev/sdk/utils';
import { resetTestData, startTestRuntime, testPacks } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { appliedContent } from '../../../src/app-state/index.ts';
import { packRecord } from '../../../src/packs/installed.ts';
import { installPackFromLocal } from '../../../src/packs/installer.ts';
import { PACK_LAYOUT } from '../../../src/packs/layout.ts';
import type { PackContentTarget } from '../../../src/packs/registry.ts';
import { applyPacks, contentRevision } from '../../../src/packs/runtime/apply.ts';
import { writeBuild } from '../../../src/testing/builds.ts';

type ImportContent = typeof importCompiledContent;

let tmp: string;
beforeEach(() => {
  resetTestData();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-apply-test-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', tmp);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const contentDir = ({ dir }: PackContentTarget) => path.join(dir, PACK_LAYOUT.contentDir);

/** What the pack ships, `text` in place of what it shipped before */
function ship(pack: PackContentTarget, text: string): void {
  fs.mkdirSync(contentDir(pack), { recursive: true });
  fs.writeFileSync(path.join(contentDir(pack), contentFile('notes')), text);
}

/** An installed pack that ships content */
function installed(id = 'notes-pack'): PackContentTarget {
  const pack = { id, dir: path.join(_appDirOf(tmp), 'packs', id) };
  ship(pack, 'first');
  return pack;
}

const NOTHING = { created: 0, updated: 0, skipped: 0 };
const failing: ImportContent = () => ({ notes: { ...NOTHING, errors: ['Note "X" is invalid'] } });
const FAILURE = 'notes: Note "X" is invalid';

/** An import that does to the record of the apply what `does` says */
const importing = (does: (record: ApplyRecord) => void = () => undefined) =>
  vi.fn<ImportContent>(({ applied }) => {
    does(applied!);
    return { notes: NOTHING };
  });
/** One that wrote these items, each with a hash of its title */
const writing = (items: Record<string, string>) =>
  importing((record) => {
    for (const [key, title] of Object.entries(items)) record.written.set(key, { entityType: 'Note', parts: { title } });
  });

describe('when a pack’s content is applied', () => {
  it('is once, and again when it is other content', () => {
    const pack = installed();
    const apply = importing();
    applyPacks([pack], apply);
    applyPacks([pack], apply);
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      compiledDir: contentDir(pack),
      applied: { before: new Map(), written: new Map(), removed: new Set() },
    });
    expect(appliedContent.get(pack.id).revision).toBe(contentRevision(contentDir(pack)));

    ship(pack, 'second');
    applyPacks([pack], apply);
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('is never for a pack without any', () => {
    const pack = { id: 'bare', dir: path.join(tmp, 'bare') };
    const apply = importing();
    applyPacks([pack], apply);
    expect(apply).not.toHaveBeenCalled();
    expect(appliedContent.get('bare')).toEqual({ revision: '', failed: false, items: {} });
  });

  it('is nothing that touches what is remembered of a pack that is off', () => {
    appliedContent.record('off-pack', { revision: 'its own', wrote: new Map() });
    applyPacks([installed()], importing());
    expect(appliedContent.get('off-pack').revision).toBe('its own');
  });

  it('has each of its parts written by what the pack registered for it', () => {
    const pack = installed();
    const index: ContentIndex = { version: 1, packId: pack.id, entries: [] };
    fs.writeFileSync(path.join(contentDir(pack), 'content.json'), JSON.stringify(index));
    const appliers = ['settings', 'notes'].map((key) => ({ key, apply: vi.fn(() => NOTHING) }));
    testPacks.appliers.set(pack.id, appliers);
    onTestFinished(() => void testPacks.appliers.delete(pack.id));
    applyPacks([pack], importCompiledContent);
    for (const { apply } of appliers) expect(apply).toHaveBeenCalledOnce();
  });
});

it('brings the rows to each version that the pack ships, but for those that the user changed or deleted', () => {
  startTestRuntime({ rowRules: { Note: { fields: { title: { type: 'string' }, body: { type: 'string' } } } } });
  const pack = installed();
  testPacks.appliers.set(pack.id, [createFormatApplier({ key: 'notes', entities: ['Note'], identity: ['title'] })]);
  onTestFinished(() => void testPacks.appliers.delete(pack.id));
  const index: ContentIndex = { version: 1, packId: pack.id, entries: [] };
  fs.writeFileSync(path.join(contentDir(pack), 'content.json'), JSON.stringify(index));
  const applied = (body: string) => {
    const records = ['Changed', 'Deleted', 'Plain'].map((title) => ({ entity: 'Note', title, body, contentHash: `${title} ${body}` }));
    ship(pack, JSON.stringify({ records }));
    expect(applyPacks([pack])).toEqual([]);
    return untypedQuery.of('Note').orderBy('title').all();
  };

  const [changed, deleted] = applied('first');
  untypedUpdate(changed!.id, { body: 'mine' });
  destroy(deleted!.id);
  for (const body of ['second', 'third']) {
    expect(applied(body)).toMatchObject([
      { title: 'Changed', body: 'mine' },
      { title: 'Plain', body },
    ]);
  }
});

describe('content that can’t be applied', () => {
  const lastError = (pack: PackContentTarget) => packRecord(pack.id).lastError;

  it.each<[what: string, apply: ImportContent, error: string]>([
    ['reported what is wrong', failing, FAILURE],
    [
      'threw',
      () => {
        throw new Error('boom');
      },
      'boom',
    ],
  ])('is remembered with why, and stops no other pack, when its import %s', (_what, apply, error) => {
    const [pack, other] = [installed('bad-pack'), installed('good-pack')];
    const failures = applyPacks([pack, other], (options) =>
      options.compiledDir === contentDir(pack) ? apply(options) : importing()(options),
    );
    expect(failures).toEqual([{ packId: 'bad-pack', errors: [error] }]);
    expect(lastError(pack)).toBe(error);
    expect(appliedContent.get('bad-pack')).toMatchObject({ failed: true, revision: contentRevision(contentDir(pack)) });
    expect(appliedContent.get('good-pack')).toMatchObject({ failed: false, revision: contentRevision(contentDir(other)) });
  });

  it('isn’t tried again until it is other content, and its error stays until then', () => {
    const pack = installed();
    applyPacks([pack], failing);
    const apply = importing();
    expect(applyPacks([pack], apply)).toEqual([]);
    expect(apply).not.toHaveBeenCalled();
    expect(lastError(pack)).toBe(FAILURE);

    ship(pack, 'mended');
    applyPacks([pack], apply);
    expect(apply).toHaveBeenCalledOnce();
    expect(lastError(pack)).toBeUndefined();
    expect(appliedContent.get(pack.id).failed).toBe(false);
  });

  it('gives way to what was applied before it, though that was applied once', () => {
    const pack = installed();
    applyPacks([pack], importing());
    ship(pack, 'broken');
    applyPacks([pack], failing);
    ship(pack, 'first');
    const apply = importing();
    applyPacks([pack], apply);
    expect(apply).toHaveBeenCalledOnce();
    expect(lastError(pack)).toBeUndefined();
  });

  it('is over once the pack ships none', () => {
    const pack = installed();
    applyPacks([pack], failing);
    fs.rmSync(contentDir(pack), { recursive: true });
    applyPacks([pack], importing());
    expect(lastError(pack)).toBeUndefined();
    expect(appliedContent.get(pack.id).failed).toBe(false);
  });

  it('is remembered with what of it was written all the same', () => {
    const pack = installed();
    applyPacks([pack], (options) => ({ ...writing({ a: 'one' })(options), ...failing(options) }));
    expect(appliedContent.get(pack.id)).toMatchObject({ failed: true, items: { a: { entityType: 'Note', parts: { title: 'one' } } } });
  });

  it('is remembered as having done nothing where its import threw, which undoes all of it', () => {
    const pack = installed();
    applyPacks([pack], writing({ a: 'one' }));
    ship(pack, 'second');
    applyPacks([pack], (options) => {
      writing({ b: 'two' })(options);
      options.applied!.removed.add('a');
      throw new Error('boom');
    });
    expect(appliedContent.get(pack.id).items).toEqual({ a: { entityType: 'Note', parts: { title: 'one' } } });
  });
});

describe('what is remembered of the items', () => {
  const itemsOf = (pack: PackContentTarget) => appliedContent.get(pack.id).items;
  const note = (title: string) => ({ entityType: 'Note', parts: { title } });

  it('is what the last apply wrote of each, which the next is given, and keeps for one it doesn’t write', () => {
    const pack = installed();
    applyPacks([pack], writing({ a: 'one', b: 'two' }));
    ship(pack, 'second');
    let before: ApplyRecord['before'] | undefined;
    applyPacks(
      [pack],
      importing((record) => {
        before = new Map(record.before);
        record.written.set('a', note('other'));
      }),
    );
    expect(before).toEqual(
      new Map([
        ['a', note('one')],
        ['b', note('two')],
      ]),
    );
    expect(itemsOf(pack)).toEqual({ a: note('other'), b: note('two') });
  });

  it('goes with an item that was removed, and stays for one that is left alone', () => {
    const pack = installed();
    applyPacks([pack], writing({ kept: 'one', removed: 'two' }));
    ship(pack, 'second');
    applyPacks(
      [pack],
      importing((record) => void record.removed.add('removed')),
    );
    expect(itemsOf(pack)).toEqual({ kept: note('one') });
  });
});

describe('the revision of content', () => {
  let dir: string;
  beforeEach(() => {
    dir = path.join(tmp, 'content');
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  });
  const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);

  it('is empty for a folder with nothing in it', () => {
    expect(contentRevision(dir)).toBe('');
  });

  it('is another for other text, for the same text in another file, and for another picture', () => {
    const revisions = new Set([contentRevision(dir)]);
    const changes: Array<() => void> = [
      () => write('notes.content.json', '[]'),
      () => write('notes.content.json', '[1]'),
      () => fs.renameSync(path.join(dir, 'notes.content.json'), path.join(dir, 'memos.content.json')),
      () => write('media/diagram.png', 'first'),
      () => write('media/diagram.png', 'second'),
    ];
    for (const change of changes) {
      change();
      revisions.add(contentRevision(dir));
    }
    expect(revisions.size).toBe(changes.length + 1);
  });

  it('is the same for a pack that is installed again as it was, though each of its files is new', async () => {
    const source = path.join(tmp, 'source');
    const pack = testPack({
      id: 'notes-pack',
      features: { notes: { entities: { Note: entity({ title: text() }) } } },
      content: { notes: { path: './src/content/notes', format: { format: 'json', entity: 'Note', identity: ['title'] } } },
    });
    writeBuild(path.join(source, 'dist'), pack.manifest);
    const packs = path.join(_appDirOf(tmp), 'packs');
    const install = async () => contentRevision(contentDir({ id: 'notes-pack', dir: (await installPackFromLocal(source, packs)).dir }));
    const first = await install();
    expect(first).not.toBe('');
    expect(await install()).toBe(first);
  });
});
