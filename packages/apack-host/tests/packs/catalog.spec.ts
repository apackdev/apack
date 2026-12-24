// The catalog of the packs there are: read from their builds without running any of them, changed as a whole or not at all,
// and told of only when something of it is another.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack, type TestPack } from '@apackdev/host/testing';
import { choice, entity, text } from '@apackdev/sdk/define';
import type { HelpDocument } from '@apackdev/sdk/framework';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileSettingsCatalog } from '../../src/features/settings/validation.ts';
import { createPackCatalog, installedPackCatalog, type PackCatalog } from '../../src/packs/catalog.ts';
import type { PackRecord } from '../../src/packs/installed.ts';
import { PACK_LAYOUT } from '../../src/packs/layout.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import { assertPackSettings } from '../../src/packs/settings-admission.ts';
import { writeBuild } from '../../src/testing/builds.ts';

startTestRuntime({ appVersion: '1.0.0' });

let packsDir: string;
let catalog: PackCatalog;
beforeEach(() => {
  packsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-catalog-'));
  catalog = createPackCatalog();
});
afterEach(() => fs.rmSync(packsDir, { recursive: true, force: true }));

const surface = { label: 'Memos', icon: 'StickyNote', page: './page.vue' } as const;
const sorted = (by = 'newest') => ({ settings: { sort: text({ default: by }) } });
const settingsOf = (packId: string) => catalog.settings().features[`${packId}/memos`];
const ids = () => catalog.getSnapshot().packs.map(({ manifest }) => manifest.id);

const article = (id: string, over: Partial<HelpDocument> = {}): HelpDocument => ({ id, title: id, body: 'Go', ...over });
const install = (pack: TestPack, help?: HelpDocument[]) => {
  const dir = path.join(packsDir, pack.id);
  const dslDefinitions = pack.dsl && Object.fromEntries(Object.keys(pack.dsl).map((name) => [name, `declare const ${name}: string;`]));
  writeBuild(dir, testPack({ ...pack, ...(help && { help: './src/help' }) }).manifest, { help, dslDefinitions });
  return dir;
};
const recordsOf = (records: Record<string, Partial<PackRecord>> = {}): Map<string, PackRecord> =>
  new Map(Object.entries(records).map(([id, record]) => [id, { id, enabled: true, ...record } as PackRecord]));
const read = (records?: Record<string, Partial<PackRecord>>, options?: { admitSettings?: boolean }) =>
  catalog.readInstalled(packsDir, recordsOf(records), options);

describe('the installed packs', () => {
  it('are what their builds say, those that are off too, and none of their code is run', () => {
    const dsl = { memo: { entry: './src/defs/memo.ts' } } as const;
    const dir = install({ id: 'memo-pack', name: 'Memos', features: { memos: { surface, ...sorted() } }, dsl }, [article('start')]);
    read({ 'memo-pack': { enabled: false } });
    expect(catalog.get('memo-pack')).toMatchObject({
      dir,
      enabled: false,
      build: expect.stringMatching(/^[a-f0-9]{64}$/),
      manifest: { features: { memos: { surface: { label: 'Memos', page: true } } } },
    });
    expect(settingsOf('memo-pack')).toMatchObject({ defaults: { sort: 'newest' } });
    expect(catalog.help().articles).toMatchObject([{ packId: 'memo-pack', packName: 'Memos', id: 'start' }]);
    expect(catalog.dslDefinitions()).toEqual({ 'memo-pack': { memo: 'declare const memo: string;' } });
  });

  it('are gone once their folder is', () => {
    const dir = install({ id: 'memo-pack', features: { memos: sorted() } });
    read();
    fs.rmSync(dir, { recursive: true });
    read();
    expect(ids()).toEqual([]);
    expect(settingsOf('memo-pack')).toBeUndefined();
  });

  it('keep what they last said when a build of theirs can’t be read any more, with why', () => {
    const dir = install({ id: 'memo-pack', features: { memos: sorted() } });
    read();
    fs.appendFileSync(path.join(dir, PACK_LAYOUT.manifest), ' ');
    read({ 'memo-pack': { enabled: false } });
    expect(settingsOf('memo-pack')).toMatchObject({ defaults: { sort: 'newest' } });
    expect(catalog.get('memo-pack')?.enabled).toBe(false);
    expect(catalog.getSnapshot().problems).toEqual([
      { id: 'memo-pack', dir, enabled: false, message: expect.stringContaining(`checksum mismatch ${PACK_LAYOUT.manifest}`) },
    ]);
  });
});

describe('two packs with a name in common', () => {
  const claiming: Omit<TestPack, 'id'> = { features: { memos: { designation: 'memos', ...sorted() } } };
  const taken = (by: string, id: string) => `Designation "memos" is claimed by both "${by}/memos" and "${id}/memos"`;

  it('leave it with the one that comes with the app, and else with the first by id', () => {
    for (const id of ['a-pack', 'b-pack', 'c-pack']) install({ id, ...claiming });
    read({ 'b-pack': { updatesWith: 'app' } });
    expect(ids()).toEqual(['b-pack']);
    expect(catalog.getSnapshot().problems.map(({ id, message }) => [id, message])).toEqual([
      ['a-pack', taken('b-pack', 'a-pack')],
      ['c-pack', taken('b-pack', 'c-pack')],
    ]);
    expect(catalog.getSnapshot().problems[0].manifest).toMatchObject({ id: 'a-pack' });
    read();
    expect(ids()).toEqual(['a-pack']);
  });

  it('leave it with the program’s own, whichever was there first', () => {
    install({ id: 'a-pack', ...claiming });
    catalog.declare(testPack({ id: 'own-pack', ...claiming }));
    read();
    expect(ids()).toEqual(['own-pack']);
    expect(catalog.getSnapshot().problems).toMatchObject([{ id: 'a-pack', message: taken('own-pack', 'a-pack') }]);
  });

  it('are both there while one is off', () => {
    for (const id of ['a-pack', 'b-pack']) install({ id, ...claiming });
    read({ 'a-pack': { enabled: false } });
    expect(ids()).toEqual(['a-pack', 'b-pack']);
    expect(catalog.getSnapshot().problems).toEqual([]);
  });

  it('are refused before the second is placed, or switched on', () => {
    install({ id: 'a-pack', ...claiming });
    read();
    const { manifest } = testPack({ id: 'b-pack', ...claiming });
    expect(() => catalog.assertFits({ manifest, enabled: true })).toThrow(taken('a-pack', 'b-pack'));
    expect(() => catalog.assertFits({ manifest, enabled: false })).not.toThrow();
    // Another version of the pack that has the name takes it over from itself
    expect(() =>
      catalog.assertFits({ manifest: testPack({ id: 'a-pack', version: '2.0.0', ...claiming }).manifest, enabled: true }),
    ).not.toThrow();
  });
});

describe('a pack that comes with the program', () => {
  it('is listed before the installed ones, and stays when those are read again', () => {
    install({ id: 'a-pack' });
    read();
    catalog.declare(testPack({ id: 'own-pack' }));
    read();
    expect(ids()).toEqual(['own-pack', 'a-pack']);
    expect(catalog.get('own-pack')).toMatchObject({ enabled: true });
    catalog.withdraw('own-pack');
    catalog.withdraw('a-pack');
    expect(ids()).toEqual(['a-pack']);
  });

  it('is refused whole when a name of it is taken, and when it is declared twice', () => {
    catalog.declare(testPack({ id: 'own-pack', features: { memos: { designation: 'memos' } } }));
    const before = catalog.getSnapshot();
    expect(() => catalog.declare(testPack({ id: 'own-pack' }))).toThrow('Pack "own-pack" is declared twice');
    expect(() => catalog.declare(testPack({ id: 'other-pack', features: { notes: { designation: 'memos' } } }))).toThrow(
      'is claimed by both',
    );
    expect(catalog.getSnapshot()).toBe(before);
  });
});

describe('what a change is', () => {
  it('is nothing when all is as it was: nobody is told, and what was handed out stays what it is', () => {
    install({ id: 'memo-pack', features: { memos: sorted() } });
    read();
    const [snapshot, settings] = [catalog.getSnapshot(), catalog.settings()];
    const heard = vi.fn();
    catalog.onChanged(heard);
    install({ id: 'memo-pack', features: { memos: sorted() } });
    read();
    expect(heard).not.toHaveBeenCalled();
    expect(catalog.getSnapshot()).toBe(snapshot);
    expect(catalog.settings()).toBe(settings);
  });

  it('leaves the settings what they are when only something else changed, and asks nobody about them', () => {
    install({ id: 'memo-pack', features: { memos: sorted() } });
    read();
    const settings = catalog.settings();
    const admit = vi.fn();
    catalog.setSettingsAdmission(admit);
    install({ id: 'card-pack' });
    read();
    expect(ids()).toEqual(['card-pack', 'memo-pack']);
    expect(catalog.settings()).toBe(settings);
    expect(admit).not.toHaveBeenCalled();
  });

  it('is told of once it is made, to every listener, though one throws', () => {
    const heard: string[][] = [];
    catalog.onChanged(() => {
      throw new Error('a listener of a case');
    });
    const stop = catalog.onChanged(() => heard.push(ids()));
    install({ id: 'memo-pack' });
    read();
    stop();
    install({ id: 'card-pack' });
    read();
    expect(heard).toEqual([['memo-pack']]);
  });
});

describe('the settings a user chose', () => {
  const choosing = (...options: string[]): TestPack => ({
    id: 'memo-pack',
    features: { memos: { settings: { sort: choice({ options: options as [string, ...string[]], default: options[0] }) } } },
  });
  const chosen = { features: { 'memo-pack/memos': { sort: 'oldest' } } };

  it('refuse a build that wouldn’t take them, and all that was there stays', () => {
    install(choosing('newest', 'oldest'));
    read();
    const before = catalog.getSnapshot();
    catalog.setSettingsAdmission((settings) => compileSettingsCatalog(settings).validate(chosen));
    const narrower = choosing('newest', 'title');
    expect(() => catalog.assertFits({ manifest: testPack(narrower).manifest, enabled: true })).toThrow('memo-pack/memos');
    install(narrower);
    expect(() => read()).toThrow('memo-pack/memos');
    expect(catalog.getSnapshot()).toBe(before);
    expect(settingsOf('memo-pack')).toMatchObject({ schema: { properties: { sort: { enum: ['newest', 'oldest'] } } } });
  });

  it('are taken as they are found when the app starts, which has nothing yet to keep', () => {
    catalog.setSettingsAdmission((settings) => compileSettingsCatalog(settings).validate(chosen));
    install(choosing('newest', 'title'));
    read({}, { admitSettings: false });
    expect(ids()).toEqual(['memo-pack']);

    const registry = createPackRegistry();
    registry.catalog.setSettingsAdmission((settings) => compileSettingsCatalog(settings).validate(chosen));
    expect(registry.refreshCatalog(packsDir, recordsOf())).toHaveLength(1);
    install(choosing('title'));
    expect(() => registry.refreshCatalog(packsDir, recordsOf())).toThrow('memo-pack/memos');
  });

  it('are held to a pack that isn’t there yet by those of them that are its own', () => {
    const { manifest } = testPack(choosing('newest', 'title'));
    expect(() => assertPackSettings(manifest, chosen)).toThrow('Pack "memo-pack" settings were refused');
    expect(() => assertPackSettings(manifest, { features: { 'absent/memos': { anything: 42 } } })).not.toThrow();
  });
});

it('has the app’s own settings with no pack there', () => {
  expect(catalog.settings()).toMatchObject({ app: { title: 'App', defaults: { appearance: 'dark' } }, packs: {}, features: {} });
});

it('keeps apart what two packs call the same: a group of settings, a feature, an article', () => {
  for (const id of ['b-pack', 'a-pack']) {
    install(
      {
        id,
        name: id,
        features: { memos: sorted(id) },
        settings: { assistant: { title: 'Assistant', fields: { name: text({ default: id }) } } },
      },
      [article('start')],
    );
  }
  read();
  expect(catalog.settings().packs).toMatchObject({
    'a-pack': { assistant: { defaults: { name: 'a-pack' } } },
    'b-pack': { assistant: { defaults: { name: 'b-pack' } } },
  });
  expect(settingsOf('b-pack')).toMatchObject({ defaults: { sort: 'b-pack' } });
  expect(catalog.help().articles.map(({ packId, id }) => `${packId}/${id}`)).toEqual(['a-pack/start', 'b-pack/start']);
});

it('lists a pack’s articles in the order it gives them, and those without one after, by their titles', () => {
  install({ id: 'memo-pack' }, [article('zebra'), article('last', { order: 2 }), article('apple'), article('first', { order: 1 })]);
  read();
  expect(catalog.help().articles.map(({ id }) => id)).toEqual(['first', 'last', 'apple', 'zebra']);
});

describe('the packs of a folder, for a tool', () => {
  it('are refused when one that is on can’t be read, naming it, and not for one that is off', () => {
    install({ id: 'memo-pack', features: { memos: { entities: { Memo: entity({ title: text() }) } } } });
    fs.mkdirSync(path.join(packsDir, 'broken-pack'));
    expect(() => installedPackCatalog(packsDir, recordsOf())).toThrow(
      `Pack "broken-pack" in ${path.join(packsDir, 'broken-pack')}: its build`,
    );
    const { packs } = installedPackCatalog(packsDir, recordsOf({ 'broken-pack': { enabled: false } })).getSnapshot();
    expect(packs.map(({ manifest }) => manifest.id)).toEqual(['memo-pack']);
  });
});
