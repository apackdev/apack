// The registry of the packs that run: what each has under its names is found while it is registered and gone after it, and a
// change that is refused leaves everything as it was.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { blockRegistry, getDesignated, hasDesignation } from '@apackdev/sdk';
import { CONTENT_INDEX_FILE } from '@apackdev/sdk/framework';
import { choice, defineAction, defineFlow, defineStep, entity, object, relation, text, type AnyFeature } from '@apackdev/sdk/define';
import {
  getFlowEvents,
  getSettingsCatalog,
  getShippedFlows,
  getShippedScripts,
  getShippedSteps,
  onPackCatalogChanged,
} from '@apackdev/sdk/framework';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { importCompiledContent } from '@apackdev/sdk/utils';
import { state } from '@apackdev/state';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { HOST_ENTITIES } from '../../src/app-state/index.ts';
import { hostPack } from '../../src/features/registration.ts';
import { createPackRegistry, type LoadedPack, type PackRegistry } from '../../src/packs/registry.ts';
import { HOST } from '../../src/refs.ts';

let registry: PackRegistry;
/** The one that the SDK's lookups read, each case's own */
const bound = new Proxy({} as PackRegistry, { get: (_, name) => Reflect.get(registry, name) });
startTestRuntime({ packs: bound });
beforeEach(() => {
  registry = createPackRegistry();
});

const machine = state<{ data: { count: number } }, { type: 'BUMP' }, { total: { args: object; answer: number } }>()({
  data: { count: 0 },
  on: { BUMP: () => undefined },
  answers: { total: (_event, { data }) => data.count },
});
const surface = { label: 'Memos', icon: 'StickyNote', page: './page.vue' } as const;
const step = (label: string) => defineStep({ label, icon: 'Stamp', run: () => null });
const Memo = entity({ title: text() });

/** The pack as an installed one: with a folder, and as a build */
const installed = (pack: LoadedPack, revision = 'first'): LoadedPack => ({
  ...pack,
  dir: `/packs/${pack.manifest.id}`,
  build: { revision, files: {} },
});

/** A pack with something of every kind, each under a name with `name` in it */
const everything = (id: string, name: string, over: Partial<AnyFeature['definition']> = {}): LoadedPack =>
  testPack({
    id,
    features: {
      memos: {
        designation: name,
        entities: { [name]: entity({ title: text() }) },
        relations: { [`${name}_of`]: relation() },
        settings: { sort: text({ default: name }) },
        system: machine,
        surface,
        services: { [name]: { from: id } },
        flowEvents: { [`${name}.added`]: object({ title: text() }) },
        steps: { [name]: step(name) },
        blocks: { [`${name}-block`]: { kind: 'input', fe: './block.vue' } },
        ...over,
      },
    },
    scripts: [defineAction({ id: name, label: name, category: 'General', run: () => null })],
    flows: [defineFlow({ id: name, label: name, triggers: [] })],
  });

/** What the lookups answer of `everything(id, name)` */
const found = (id: string, name: string) => ({
  system: registry.systemIds().includes(`${id}/memos` as never),
  surface: registry.surfaceIds().includes(`${id}/memos` as never),
  designation: hasDesignation(name) && getDesignated(name) === `${id}/memos`,
  entity: Object.hasOwn(registry.dataRules().entities, name),
  relation: Object.hasOwn(registry.dataRules().relations, `${name}_of`),
  settings: Object.hasOwn(getSettingsCatalog().features, `${id}/memos`),
  service: Object.hasOwn(registry.getRegisteredServices(), name),
  flowEvent: getFlowEvents().has(`${name}.added`),
  step: getShippedSteps().has(`${id}/${name}`),
  block: blockRegistry.has(`${name}-block`),
  script: getShippedScripts().some((script) => script.id === `${id}/${name}`),
  flow: getShippedFlows().some((flow) => flow.id === `${id}/${name}`),
});
const all = (is: boolean) => Object.fromEntries(Object.keys(found('any', 'any')).map((kind) => [kind, is]));

describe('what a pack has under its names', () => {
  it('is found while the pack is registered, and gone once it is not', () => {
    registry.registerPack(everything('memo-pack', 'memo'));
    registry.registerPack(everything('card-pack', 'card'));
    expect(found('memo-pack', 'memo')).toEqual(all(true));

    registry.unregisterPack('memo-pack');
    expect(found('memo-pack', 'memo')).toEqual(all(false));
    expect(found('card-pack', 'card')).toEqual(all(true));
  });

  it('is not found of a pack that was refused, and the pack it met keeps all of its own', () => {
    registry.registerPack(everything('memo-pack', 'memo'));
    expect(() => registry.registerPack(everything('card-pack', 'card', { designation: 'memo' }))).toThrow(
      'Designation "memo" is claimed by both "memo-pack/memos" and "card-pack/memos"',
    );
    expect(found('card-pack', 'card')).toEqual(all(false));
    expect(found('memo-pack', 'memo')).toEqual(all(true));
  });

  it('is of the build that took the place of another from then on', () => {
    registry.registerPack(installed(everything('memo-pack', 'memo')));
    registry.replacePack(installed(everything('memo-pack', 'card'), 'second'));
    expect(registry.getRegisteredServices()).toEqual({ card: { from: 'memo-pack' } });
    expect([...getShippedSteps().keys()]).toEqual(['memo-pack/card']);
  });

  it('is of one registry alone, though two have the same pack', () => {
    const other = createPackRegistry();
    registry.registerPack(everything('memo-pack', 'memo'));
    other.registerPack(everything('memo-pack', 'memo'));
    other.registerPack(everything('card-pack', 'card'));
    expect(registry.designation('card')).toBeUndefined();
    expect(getSettingsCatalog().features).not.toHaveProperty('card-pack/memos');
    other.unregisterPack('memo-pack');
    expect(found('memo-pack', 'memo')).toEqual(all(true));
  });
});

describe('a change to the packs', () => {
  it('is refused for a pack that is there already, or isn’t', () => {
    registry.registerPack(testPack({ id: 'memo-pack' }));
    expect(() => registry.registerPack(testPack({ id: 'memo-pack' }))).toThrow('Pack "memo-pack" is already registered');
    expect(() => registry.unregisterPack('card-pack')).toThrow('Pack "card-pack" is not registered');
    expect(() => registry.replacePack(installed(testPack({ id: 'card-pack' })))).toThrow('Pack "card-pack" is not registered');
    expect(() => registry.replacePack(installed(testPack({ id: 'memo-pack' })))).toThrow('comes with the program');
  });

  it('is told once it is made, and not at all when it is refused', () => {
    const told: [packId: string, isThere: boolean][] = [];
    const stop = registry.onRegistrationChanged((packId) => told.push([packId, registry.getPackRegistration(packId) !== null]));
    const pack = installed(testPack({ id: 'memo-pack' }));
    registry.registerPack(pack);
    registry.replacePack(pack);
    expect(() => registry.registerPack(pack)).toThrow('already');
    registry.unregisterPack('memo-pack');
    stop();
    registry.registerPack(pack);
    expect(told).toEqual([
      ['memo-pack', true],
      ['memo-pack', true],
      ['memo-pack', false],
    ]);
  });

  it('is another registration of an installed pack each time, by the same build too', () => {
    const pack = installed(testPack({ id: 'memo-pack' }));
    const ids = [registry.registerPack, registry.replacePack].map((put) => {
      put(pack);
      return registry.loadedPacks()[0].registrationId;
    });
    expect(new Set(ids).size).toBe(2);
    expect(registry.loadedPacks()).toMatchObject([
      { manifest: { id: 'memo-pack' }, dir: '/packs/memo-pack', build: { revision: 'first' } },
    ]);
  });

  it('forgets why the pack didn’t run', () => {
    registry.recordLoadProblem('memo-pack', 'its code threw');
    expect(registry.loadProblem('memo-pack')).toBe('its code threw');
    registry.registerPack(installed(testPack({ id: 'memo-pack' })));
    expect(registry.loadProblem('memo-pack')).toBeUndefined();
  });
});

describe('a pack that comes with the program', () => {
  it('is in the catalog for as long as it is registered, and none of the installed ones that run', () => {
    registry.registerPack(testPack({ id: 'memo-pack' }));
    expect(registry.catalogPacks()).toMatchObject([{ manifest: { id: 'memo-pack' }, enabled: true }]);
    expect(registry.loadedPacks()).toEqual([]);
    registry.unregisterPack('memo-pack');
    expect(registry.catalogPacks()).toEqual([]);
  });

  it('is the app’s own too, whose features play no role, so that a pack may take any', () => {
    registry.registerPack(hostPack({ application: machine }));
    for (const feature of Object.values(registry.getPackRegistration('host')!.features!)) expect(feature.designation).toBeUndefined();
    registry.registerPack(testPack({ id: 'memo-pack', features: { settings: { designation: 'settings' } } }));
    expect(getDesignated('settings')).toBe('memo-pack/settings');
  });
});

describe('what a system takes', () => {
  it('is what its machine has a handler for in any of its states, and what the app tells every system', () => {
    const doors = state<{ states: { open: {}; closed: {} } }, { type: 'OPEN' } | { type: 'CLOSE' }>()({
      initial: 'closed',
      states: { closed: { on: { OPEN: () => ({ at: 'open' }) } }, open: { on: { CLOSE: () => ({ at: 'closed' }) } } },
    });
    registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { system: doors }, later: { surface } } }));
    const taken = registry.getEventValidationMap();
    expect([...taken.keys()]).toEqual(['memo-pack/memos']);
    expect([...taken.get('memo-pack/memos')!]).toEqual(expect.arrayContaining(['OPEN', 'CLOSE', 'SEND_STATE']));
    expect(taken.get('memo-pack/memos')).not.toContain('OTHER');
  });

  it('has the bus of the app among it once the app itself is registered', () => {
    expect(registry.getEventValidationMap().has(HOST.bus)).toBe(false);
    registry.registerPack(hostPack({ application: machine }));
    expect(registry.getEventValidationMap().get(HOST.bus)).toContain('PACK_CHANGED');
    expect(registry.getEventValidationMap().get(HOST.application)).toContain('BUMP');
  });

  it('is asked apart from what it answers', () => {
    registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { system: machine } } }));
    expect(registry.answersAsk('memo-pack/memos', 'total')).toBe(true);
    expect(registry.answersAsk('memo-pack/memos', 'BUMP')).toBe(false);
    expect(registry.answersAsk('memo-pack/other', 'total')).toBe(false);
    expect(registry.getEventValidationMap().get('memo-pack/memos')).not.toContain('total');
  });
});

it('gives two packs with a feature of one name an address each, and nobody a bare one', () => {
  registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { system: machine, surface } } }));
  registry.registerPack(testPack({ id: 'card-pack', features: { memos: { system: machine, surface }, later: {} } }));
  expect(registry.surfaceIds()).toEqual(['memo-pack/memos', 'card-pack/memos']);
  expect([...registry.getRegisteredSystems().keys()]).toEqual(['memo-pack/memos', 'card-pack/memos']);
  expect(registry.getRegisteredPackSystemIds('card-pack')).toEqual(['card-pack/memos']);
  expect(registry.getRegisteredPackSystemIds('other-pack')).toEqual([]);
});

describe('the entities and relations of the database', () => {
  const memos = testPack({
    id: 'memo-pack',
    features: { memos: { entities: { Memo }, relations: { cites: relation({ acyclic: true }) } } },
  });

  it('are the app’s, and what the registered packs add to them', () => {
    expect(registry.dataRules()).toEqual({ entities: HOST_ENTITIES, relations: {} });
    registry.registerPack(memos);
    expect(registry.dataRules()).toEqual({
      entities: { ...HOST_ENTITIES, Memo: { fields: { title: { type: 'string' } } } },
      relations: { cites: { acyclic: true } },
    });
    expect(registry.earsNames()).toMatchObject({ entities: { AppState: 'AppState', Memo: 'Memo' }, relKinds: { CITES: 'cites' } });
  });

  it('say what a row is held to and what a new one starts from', () => {
    const Card = entity({ title: text(), size: choice({ options: ['small', 'large'], default: 'small' }) });
    registry.registerPack(testPack({ id: 'card-pack', features: { cards: { entities: { Card } } } }));
    const { rulesOf, defaultsOf } = registry.rowFacts;
    expect(rulesOf('Card')?.fields).toMatchObject({ size: { type: 'enum', values: ['large', 'small'] } });
    expect(defaultsOf('Card')).toEqual({ size: 'small' });
    registry.unregisterPack('card-pack');
    expect([rulesOf('Card'), defaultsOf('Card')]).toEqual([undefined, undefined]);
  });

  it('are what the data is held to as a pack is registered or replaced, and not as it goes', () => {
    const held: string[][] = [];
    const stop = registry.holdData(() => held.push(Object.keys(registry.dataRules().entities)));
    registry.registerPack(installed(memos));
    registry.replacePack(installed(testPack({ id: 'memo-pack', features: { memos: { entities: { Memo, Tag: Memo } } } }), 'second'));
    registry.unregisterPack('memo-pack');
    const own = Object.keys(HOST_ENTITIES);
    expect(held).toEqual([
      [...own, 'Memo'],
      [...own, 'Memo', 'Tag'],
    ]);
    stop();
    registry.registerPack(memos);
    expect(held).toHaveLength(2);
  });

  it('keep a pack out that the data can’t be held to, and the one before in its place', () => {
    const told = vi.fn();
    const refuse = () => {
      throw new Error('Its rows hold text');
    };
    registry.onRegistrationChanged(told);
    const stop = registry.holdData(refuse);
    expect(() => registry.registerPack(memos)).toThrow('Its rows hold text');
    expect(registry.getPackRegistration('memo-pack')).toBeNull();
    expect(registry.catalog.getSnapshot().packs).toEqual([]);
    expect(registry.dataRules().entities).not.toHaveProperty('Memo');
    stop();

    registry.registerPack(installed(memos));
    registry.holdData(refuse);
    const next = installed(testPack({ id: 'memo-pack', features: { memos: { entities: { Tag: Memo } } } }), 'second');
    expect(() => registry.replacePack(next)).toThrow('Its rows hold text');
    expect(registry.loadedPacks()).toMatchObject([{ build: { revision: 'first' } }]);
    expect(Object.keys(registry.dataRules().entities)).toContain('Memo');
    expect(told).toHaveBeenCalledOnce();
  });
});

it('has a script, a flow and a step under the pack’s id, so that two packs may use one name', () => {
  const greet = (id: string) =>
    testPack({
      id,
      scripts: [defineAction({ id: 'greet', label: `Greet of ${id}`, category: 'General', run: () => null })],
      flows: [defineFlow({ id: 'greet', label: 'Greet', triggers: [] })],
      features: { memos: { steps: { greet: step(`Greet of ${id}`) } } },
    });
  registry.registerPack(greet('memo-pack'));
  registry.registerPack(greet('card-pack'));
  for (const kind of [registry.scripts(), registry.steps()]) {
    expect([...kind].map(([id, { label }]) => [id, label])).toEqual([
      ['memo-pack/greet', 'Greet of memo-pack'],
      ['card-pack/greet', 'Greet of card-pack'],
    ]);
  }
  expect([...registry.flows().keys()]).toEqual(['memo-pack/greet', 'card-pack/greet']);
});

it('says of each surface whether its tab shows at first, for a pack that is on and says it', () => {
  registry.registerPack(
    testPack({ id: 'memo-pack', features: { memos: { surface: { ...surface, defaultVisible: false } }, later: { surface } } }),
  );
  expect(registry.surfaceDefaults()).toEqual({ 'memo-pack/memos': false });
});

it('tells who reads the catalog when a pack brings settings, with another revision of them', () => {
  const heard = vi.fn();
  const stop = onPackCatalogChanged(heard);
  const before = getSettingsCatalog().revision;
  registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { settings: { sort: text({ default: 'newest' }) } } } }));
  expect(getSettingsCatalog().features['memo-pack/memos']).toMatchObject({ defaults: { sort: 'newest' } });
  expect(getSettingsCatalog().revision).toBeGreaterThan(before);
  expect(heard).toHaveBeenCalledOnce();
  stop();
  registry.unregisterPack('memo-pack');
  expect(heard).toHaveBeenCalledOnce();
});

describe('the files of a pack', () => {
  const withDir = (pack: LoadedPack): LoadedPack => ({ ...pack, dir: `/packs/${pack.manifest.id}` });

  it('are its content’s, for each pack that has a folder, or for those that are asked for', () => {
    registry.registerPack(testPack({ id: 'code-pack' }));
    registry.registerPack(withDir(testPack({ id: 'memo-pack' })));
    registry.registerPack(installed(testPack({ id: 'card-pack' })));
    expect(registry.packContentTargets()).toEqual([
      { id: 'memo-pack', dir: '/packs/memo-pack' },
      { id: 'card-pack', dir: '/packs/card-pack' },
    ]);
    expect(registry.packContentTargets(['card-pack', 'code-pack'])).toEqual([{ id: 'card-pack', dir: '/packs/card-pack' }]);
  });

  it('are its pages and its workers, which a pack without a folder has nowhere', () => {
    registry.registerPack(withDir(testPack({ id: 'memo-pack', documents: './src/content/pages' })));
    registry.registerPack(testPack({ id: 'card-pack' }));
    expect([...registry.documents()]).toEqual([
      ['memo-pack', path.join('/packs/memo-pack', 'runtime/documents')],
      ['card-pack', undefined],
    ]);
    expect(registry.workerFile('memo-pack', 'count')).toBe(path.join('/packs/memo-pack', 'runtime/workers/count.cjs'));
    expect(() => registry.workerFile('card-pack', 'count')).toThrow('without the folder its workers are in');
    registry.registerPack(testPack({ id: 'page-pack', documents: './src/content/pages' }));
    expect(() => registry.documents()).toThrow('without the folder its pages are in');
  });

  it('are written by the pack’s own appliers, under the keys of its content', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-registry-'));
    onTestFinished(() => fs.rmSync(folder, { recursive: true, force: true }));
    const compiledDir = (packId: string) => {
      fs.writeFileSync(path.join(folder, CONTENT_INDEX_FILE), JSON.stringify({ version: 1, packId, entries: [] }));
      return folder;
    };
    const memos = { path: './src/content/memos', format: { format: 'json', entity: 'Memo', identity: ['title'] } } as const;
    registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { entities: { Memo } } }, content: { memos } }));
    expect(Object.keys(importCompiledContent({ compiledDir: compiledDir('memo-pack') }))).toEqual(['memos']);
    expect(importCompiledContent({ compiledDir: compiledDir('card-pack') })).toEqual({});
  });
});

it('has each pack’s migrations of one line, with the version they are held to', () => {
  const up = () => {};
  registry.registerPack(
    testPack({ id: 'memo-pack', version: '2.0.0', migrations: { pack: { '1.5.0': { description: 'Rename', up } }, app: {} } }),
  );
  registry.registerPack(testPack({ id: 'card-pack' }));
  expect(registry.packMigrationTargets('pack', ['memo-pack'])).toMatchObject([
    { packId: 'memo-pack', version: '2.0.0', migrations: [{ target: '1.5.0', description: 'Rename', up }] },
  ]);
  expect(registry.packMigrationTargets('app').map(({ packId }) => packId)).toEqual(['memo-pack', 'card-pack']);
});
