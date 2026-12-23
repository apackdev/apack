import { createNativePackTestRegistry } from '@apackdev/host/testing';
// What a registered pack contributes, read through the functions packs call: each lookup sees a pack once it
// registers, loses it when it unregisters, and sees nothing of a registration that was refused.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { _createPackServices } from '@apackdev/sdk/services';
import { defineFlow } from '@apackdev/sdk/define';
import { getDesignated, hasDesignation } from '@apackdev/sdk/designations';
import { stepRegistry, type StepDefinition } from '@apackdev/sdk/steps';
import { artifactRegistry } from '@apackdev/sdk/artifacts';
import { blockRegistry } from '@apackdev/sdk/blocks';
import { _contentWriterRegistry } from '@apackdev/sdk/content';
import {
  getSettingsCatalog,
  getFlowEvents,
  getShippedFlows,
  getShippedScripts,
  onPackCatalogChanged,
  type PackRegistration,
  type ScriptManifest,
} from '@apackdev/sdk/framework';
import { importCompiledContent, type ContentApplier } from '@apackdev/sdk/utils';
import { SURFACE_EVENT_TYPES } from '@apackdev/sdk/events';

/** The events a pack's surface receives: what its pack declares, and what the app sends every surface */
const receives = (...types: string[]) => new Set([...types, ...SURFACE_EVENT_TYPES]);

// How this spec registers and unregisters packs: a registry it creates, bound for the SDK's lookups
const registry = createNativePackTestRegistry({
  settingsForPack: () => ({ get: <T>() => ({}) as T, set() {}, reset() {}, onChange: () => () => {} }),
});
startTestRuntime({ packs: registry });
const register = (pack: PackRegistration) => registry.registerPack(pack);
const unregister = (packId: string) => registry.unregisterPack(packId);

const registered: string[] = [];
afterEach(() => {
  for (const id of registered.splice(0)) unregister(id);
});

function add(pack: Partial<PackRegistration> & { id: string }): void {
  register({ ...pack } as PackRegistration);
  registered.push(pack.id);
}

function remove(packId: string): void {
  registered.splice(registered.indexOf(packId), 1);
  unregister(packId);
}

const build = (label: string): StepDefinition['build'] => ({
  compile: () => ({ entity: {}, relations: [] }),
  validate: () => [],
  getLabel: () => label,
});

const noteStep: StepDefinition = {
  type: 'note',
  kind: 'step',
  build: build('Note'),
  node: { label: 'Note', defaults: { text: '' } },
};
const tickTrigger: StepDefinition = {
  type: 'tick',
  kind: 'trigger',
  node: { label: 'Tick' },
  trigger: { trackField: 'every', compile: () => ({}), decompile: () => ({}) },
};

describe('steps', () => {
  it('creates independent nested defaults without changing the declared baseline', () => {
    const conditions = [{ label: 'Else' }];
    add({ id: 'branch-pack', steps: [{ type: 'branch', node: { label: 'Branch', defaults: { conditions } } }] });
    const first = stepRegistry.createNodeDefaults('branch');
    (first.conditions as { label: string }[])[0].label = 'Edited';
    expect(conditions).toEqual([{ label: 'Else' }]);
    expect(stepRegistry.createNodeDefaults('branch')).toEqual({ nodeType: 'branch', label: 'Branch', conditions: [{ label: 'Else' }] });
  });
  it('are found once their pack registers, and gone once it unregisters', () => {
    add({ id: 'note-pack', steps: [noteStep, tickTrigger] });

    expect(stepRegistry.get('note')).toEqual(noteStep);
    expect(stepRegistry.get('note')?.build?.compile).toBe(noteStep.build?.compile);
    expect(stepRegistry.has('tick')).toBe(true);
    expect(stepRegistry.getBuild('note')?.getLabel({}, 0)).toBe('Note');
    expect(stepRegistry.isTrigger('tick')).toBe(true);
    expect(stepRegistry.triggers()).toEqual([tickTrigger]);
    expect(stepRegistry.types()).toEqual(['note', 'tick']);
    expect(stepRegistry.all()).toEqual([noteStep, tickTrigger]);
    expect(stepRegistry.createNodeDefaults('note')).toEqual({ nodeType: 'note', label: 'Note', text: '' });

    remove('note-pack');
    expect(stepRegistry.get('note')).toBeUndefined();
    expect(stepRegistry.all()).toEqual([]);
    expect(stepRegistry.triggers()).toEqual([]);
    expect(stepRegistry.createNodeDefaults('note')).toEqual({ nodeType: 'note' });
  });

  it("aren't found when their pack's content declarations are refused", () => {
    add({ id: 'first-pack', features: { chat: { designation: 'standup' } } });
    expect(() => add({ id: 'second-pack', steps: [noteStep], features: { chat: { designation: 'standup' } } })).toThrow(
      'Designation collision',
    );
    expect(stepRegistry.get('note')).toBeUndefined();
    expect(stepRegistry.all()).toEqual([]);
  });
});

describe('scripts, flows and what those start on', () => {
  const shipped = (id: string, label: string): ScriptManifest => ({
    id,
    kind: 'action',
    label,
    category: 'General',
    params: { type: 'object', properties: {} },
    code: '',
  });

  it('are known by the pack that ships them, for as long as it is registered', () => {
    const notify = shipped('notify', 'Notify');
    const theirs = shipped('notify', 'Notify me');
    const greet = defineFlow({ id: 'greet', label: 'Greet', triggers: [] });
    add({ id: 'first-pack', scripts: [notify], flows: [greet] });
    add({ id: 'second-pack', scripts: [theirs] });
    expect([...registry.scripts()]).toEqual([
      ['first-pack/notify', notify],
      ['second-pack/notify', theirs],
    ]);
    expect([...registry.flows()]).toEqual([['first-pack/greet', greet]]);
    expect(getShippedScripts()).toEqual([
      { ...notify, id: 'first-pack/notify' },
      { ...theirs, id: 'second-pack/notify' },
    ]);
    expect(getShippedFlows()).toEqual([{ ...greet, id: 'first-pack/greet' }]);

    remove('first-pack');
    expect([...registry.scripts().keys()]).toEqual(['second-pack/notify']);
    expect(registry.flows().size).toBe(0);
  });

  it('are events by their own names, whichever feature declares them, for as long as its pack is registered', () => {
    const added = { type: 'object' as const, title: 'A note was added', properties: {} };
    const asked = { type: 'object' as const, title: 'A question was asked', properties: {} };
    add({ id: 'first-pack', features: { notes: { flowEvents: { 'note.added': added } }, chat: {} } });
    add({ id: 'second-pack', features: { chat: { flowEvents: { 'chat.asked': asked } } } });
    expect([...getFlowEvents()]).toEqual([
      ['note.added', added],
      ['chat.asked', asked],
    ]);
    remove('first-pack');
    expect([...getFlowEvents().keys()]).toEqual(['chat.asked']);
  });
});

describe('artifacts and blocks', () => {
  const cardView = { type: 'card-view' };
  const choice = { type: 'choice', kind: 'input' as const, be: { generateAsideText: () => 'Choice' } };

  it('are found once their pack registers, and gone once it unregisters', () => {
    add({ id: 'card-pack', artifacts: [cardView], blocks: [choice] });
    expect(artifactRegistry.get('card-view')).toBe(cardView);
    expect(artifactRegistry.getComponent('card-view')).toBeUndefined();
    expect(artifactRegistry.getIcon('card-view')).toBeUndefined();
    expect(artifactRegistry.all()).toEqual([cardView]);
    expect(blockRegistry.get('choice')).toBe(choice);
    expect(blockRegistry.getComponent('choice')).toBeUndefined();
    expect(blockRegistry.get('choice')?.be).toBe(choice.be);
    expect(blockRegistry.has('choice')).toBe(true);
    expect(blockRegistry.all()).toEqual([choice]);

    remove('card-pack');
    expect(artifactRegistry.has('card-view')).toBe(false);
    expect(artifactRegistry.all()).toEqual([]);
    expect(blockRegistry.get('choice')).toBeUndefined();
    expect(blockRegistry.all()).toEqual([]);
  });

  it("aren't found when their pack's content declarations are refused", () => {
    add({ id: 'memo-pack', ears: { entities: { Memo: 'Memo' }, relKinds: {}, roles: {} }, contentWriters: { Memo: {} } });
    expect(() => add({ id: 'card-pack', artifacts: [cardView], blocks: [choice], contentWriters: { Memo: {} } })).toThrow(
      'A content writer for "Memo": only entity types this pack declares',
    );
    expect(artifactRegistry.has('card-view')).toBe(false);
    expect(blockRegistry.has('choice')).toBe(false);
  });
});

describe('services', () => {
  it('are reachable through services while their pack is registered', () => {
    const memos = { list: () => [] };
    const generated = _createPackServices();
    add({ id: 'memo-pack', services: { memos }, bindServices: generated.bindServices });
    expect((generated.services.memos as typeof memos).list()).toEqual([]);
    expect(Object.keys(generated.services)).toContain('memos');

    remove('memo-pack');
    expect(() => generated.services.memos).toThrow('until the host accepts');
    expect(registry.getRegisteredServices().memos).toBeUndefined();
  });

  it("aren't reachable when their pack collides with another's", () => {
    add({ id: 'first-pack', services: { memos: {} } });
    const generated = _createPackServices();
    expect(() => add({ id: 'second-pack', services: { memos: {}, cards: {} }, bindServices: generated.bindServices })).toThrow(
      'Service collision: key "memos"',
    );
    expect(() => generated.services.cards).toThrow('until the host accepts');
    expect(registry.getRegisteredServices().cards).toBeUndefined();
  });
});

describe('designations', () => {
  const journal = { journal: { designation: 'journal', system: { machine: {} as never, receives: [] } } };

  it('resolve to the system that plays the role while its pack is registered', () => {
    add({ id: 'ext', features: journal });
    expect(hasDesignation('journal')).toBe(true);
    expect(getDesignated('journal')).toBe('ext/journal');

    remove('ext');
    expect(hasDesignation('journal')).toBe(false);
    expect(() => getDesignated('journal')).toThrow('No feature designated for "journal"');
  });

  it("keep the role with the pack that holds it when another pack's registration is refused", () => {
    add({ id: 'first', features: journal });
    expect(() => add({ id: 'second', features: journal, steps: [noteStep] })).toThrow('Designation collision');
    expect(getDesignated('journal')).toBe('first/journal');
    expect(stepRegistry.has('note')).toBe(false);
  });
});

describe('appliers', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A compiled content directory whose content.json names `packId` */
  function compiledDir(packId: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'registered-appliers-'));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, packId, entries: [] }));
    return dir;
  }
  const applier = (key: string, created: number): ContentApplier => ({ key, apply: () => ({ created, updated: 0, skipped: 0 }) });

  it("run for their pack's compiled content while it's registered, each pack's apart", () => {
    add({ id: 'pack-a', appliers: [applier('library', 1)] });
    add({ id: 'pack-b', appliers: [applier('library', 2), applier('notes', 3)] });
    expect(importCompiledContent({ compiledDir: compiledDir('pack-a') })).toEqual({ library: { created: 1, updated: 0, skipped: 0 } });
    expect(Object.keys(importCompiledContent({ compiledDir: compiledDir('pack-b') }))).toEqual(['library', 'notes']);

    remove('pack-a');
    expect(importCompiledContent({ compiledDir: compiledDir('pack-a') })).toEqual({});
  });

  it('refuse two appliers for one key in a pack, registering none of the pack', () => {
    expect(() => add({ id: 'pack-a', steps: [noteStep], appliers: [applier('notes', 1), applier('notes', 2)] })).toThrow(
      'Native pack "pack-a" runtime appliers does not match its admitted declarations',
    );
    expect(importCompiledContent({ compiledDir: compiledDir('pack-a') })).toEqual({});
    expect(stepRegistry.has('note')).toBe(false);
  });

  it("aren't run when their pack's registration is refused later on", () => {
    add({ id: 'first-pack', features: { chat: { designation: 'standup' } } });
    expect(() => add({ id: 'pack-a', appliers: [applier('notes', 1)], features: { chat: { designation: 'standup' } } })).toThrow(
      'Designation collision',
    );
    expect(importCompiledContent({ compiledDir: compiledDir('pack-a') })).toEqual({});
  });
});

// Captured keys own removal; disposing a pack must not re-read authored getters.
describe('captured contribution addresses', () => {
  it('reads a definition address once, captures data and preserves executable identity across removal', async () => {
    const { createPackRegistry } = await import('../../src/packs/registry.ts');
    const isolated = createPackRegistry({
      nativeDeclarations: [
        {
          id: 'captured-address',
          features: { lib: { description: 'Holder.', designation: 'notebook' } },
          steps: { stuck: { node: { label: 'Stuck' } } },
        },
      ],
    });
    const readType = vi.fn(() => {
      if (readType.mock.calls.length > 1) throw new Error('type cannot be read again');
      return 'stuck';
    });
    const step: StepDefinition = {
      get type() {
        return readType();
      },
      kind: 'step',
      node: { label: 'Stuck' },
    };
    isolated.registerPack({ id: 'captured-address', steps: [step], features: { lib: { designation: 'notebook' } } });
    const accepted = isolated.step('stuck');
    expect(accepted?.node?.label).toBe('Stuck');
    step.node!.label = 'Caller mutation';
    isolated.catalog.setNative([...isolated.catalog.getSnapshot().native, { id: 'another-pack' }]);
    isolated.registerPack({ id: 'another-pack' });
    expect(isolated.step('stuck')).toBe(accepted);
    expect(isolated.step('stuck')?.node?.label).toBe('Stuck');
    isolated.unregisterPack('captured-address');
    expect(readType).toHaveBeenCalledOnce();
    expect(isolated.getPackRegistration('captured-address')).toBeNull();
    expect(isolated.step('stuck')).toBeUndefined();
    expect(() => isolated.unregisterPack('captured-address')).toThrow('is not registered');
  });
});

// A refused candidate leaves accepted lookups and ownership unchanged.
describe('step wire ownership', () => {
  it('refuses another active owner and allows reuse after the owner unregisters', () => {
    const original = { type: 'shared', kind: 'step' as const, node: { label: 'Shared' }, build: build('Shared') };
    add({ id: 'first-pack', steps: [original] });
    expect(() => add({ id: 'second-pack', steps: [{ ...original, node: { label: 'Second' } }] })).toThrow(
      /Step "shared".*first-pack.*second-pack/,
    );
    expect(stepRegistry.get('shared')?.node?.label).toBe('Shared');
    expect(stepRegistry.get('shared')?.build?.compile).toBe(original.build?.compile);
    remove('first-pack');
    add({ id: 'second-pack', steps: [{ ...original, node: { label: 'Second' } }] });
    expect(stepRegistry.get('shared')?.node?.label).toBe('Second');
  });

  it('is gone once the last pack contributing it unregisters', () => {
    add({ id: 'only-pack', artifacts: [{ type: 'solo-view' }] });
    expect(artifactRegistry.has('solo-view')).toBe(true);

    remove('only-pack');
    expect(artifactRegistry.has('solo-view')).toBe(false);
  });
});

// A surface is addressed `<packId>/<featureId>`, so two packs with a `memos` feature have a surface each and
// neither shadows the other.
describe('two packs naming the same feature', () => {
  const withSurface = (id: string, featureId: string, receives: string[]) => ({ id, features: { [featureId]: { surface: { receives } } } });

  it('both register, each addressing its own surface', () => {
    add({ ...withSurface('first-pack', 'memos', ['FIRST_EVENT']), steps: [noteStep] });
    add(withSurface('second-pack', 'memos', ['SECOND_EVENT']));

    const map = registry.getSurfaceEventValidationMap();
    expect(map.get('first-pack/memos')).toEqual(receives('FIRST_EVENT'));
    expect(map.get('second-pack/memos')).toEqual(receives('SECOND_EVENT'));
    expect(map.has('memos'), "a bare feature id is nobody's address").toBe(false);
    expect(stepRegistry.has('note')).toBe(true);
  });

  // The host is the pack `host`; a pack naming a feature after one of its features still gets a ref of its own
  it("leaves the host's own surface alone when a feature is named after it", () => {
    const host = registry.getSurfaceEventValidationMap().get('host/application');
    add(withSurface('impostor', 'application', ['HIJACKED']));

    expect(registry.getSurfaceEventValidationMap().get('host/application')).toEqual(host);
    expect(registry.getSurfaceEventValidationMap().get('impostor/application')).toEqual(receives('HIJACKED'));
  });
});

describe('a pack whose registration is refused', () => {
  const scratch: string[] = [];
  afterEach(() => {
    for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  /** A compiled content directory whose content.json names `packId` */
  const contentOf = (packId: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refused-rollback-'));
    scratch.push(dir);
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ version: 1, packId, entries: [] }));
    return dir;
  };
  const anApplier = (key: string): ContentApplier => ({ key, apply: () => ({ created: 1, updated: 0, skipped: 0 }) });

  it('takes back every kind it had registered, and leaves the pack it collided with whole', () => {
    add({
      id: 'incumbent',
      steps: [noteStep],
      artifacts: [{ type: 'note-view' }],
      blocks: [{ type: 'note-block' }],
      ears: { entities: { Note: 'Note' }, relKinds: {}, roles: {} },
      contentWriters: { Note: {} },
      appliers: [anApplier('notes')],
      features: {
        notes: {
          designation: 'notebook',
          surface: { receives: [] },
          settings: { defaults: { from: 'incumbent' }, schema: { type: 'object' } },
        },
      },
    });

    // Every kind of its own, and the role the incumbent already plays — the candidate is refused atomically
    expect(() =>
      add({
        id: 'refused',
        steps: [tickTrigger],
        artifacts: [{ type: 'card-view' }],
        blocks: [{ type: 'card-block' }],
        ears: { entities: { Card: 'Card' }, relKinds: {}, roles: {} },
        contentWriters: { Card: {} },
        appliers: [anApplier('cards')],
        features: { cards: { designation: 'notebook', surface: { receives: [] }, settings: { defaults: {}, schema: { type: 'object' } } } },
      }),
    ).toThrow('Designation collision');

    // Nothing of the refused pack survives
    expect(stepRegistry.has('tick')).toBe(false);
    expect(artifactRegistry.has('card-view')).toBe(false);
    expect(blockRegistry.has('card-block')).toBe(false);
    expect(_contentWriterRegistry.get('Card')).toBeUndefined();
    expect(importCompiledContent({ compiledDir: contentOf('refused') })).toEqual({});
    expect(getSettingsCatalog().features).not.toHaveProperty('refused/cards');

    // ...and nothing of the incumbent's was taken with it
    expect(stepRegistry.has('note')).toBe(true);
    expect(artifactRegistry.has('note-view')).toBe(true);
    expect(blockRegistry.has('note-block')).toBe(true);
    expect(_contentWriterRegistry.get('Note')).toBeDefined();
    expect(getSettingsCatalog().features).toHaveProperty('incumbent/notes');
  });

  it('leaves no origin behind either', () => {
    add({ id: 'holder-pack', features: { chat: { designation: 'standup' } } });
    const origin = {
      declarationRevision: 'fixture-revision',
      id: 'refused-pack',
      name: 'Refused',
      version: '1.0.0',
      dir: '/packs/refused-pack',
    };

    expect(() => registry.registerPack({ id: 'refused-pack', features: { chat: { designation: 'standup' } } }, origin)).toThrow(
      'Designation collision',
    );

    expect(registry.packOrigin('refused-pack')).toBeNull();
    expect(registry.loadedPacks().map((o) => o.id)).not.toContain('refused-pack');
  });
});

it('reads declared visibility before runtime registration and follows declaration replacement', () => {
  const isolated = createNativePackTestRegistry({
    settingsForPack: () => ({ get: <T>() => ({}) as T, set() {}, reset() {}, onChange: () => () => {} }),
  });
  isolated.catalog.setNative([
    {
      id: 'static-pack',
      features: {
        view: {
          description: 'A declared navigation destination.',
          surface: {
            label: 'View',
            state: 'unavailable.ts#state',
            defaultVisible: false,
          },
        },
      },
    },
  ]);
  expect(isolated.getPackRegistration('static-pack')).toBeNull();
  expect(isolated.surfaceDefaults()).toEqual({ 'static-pack/view': false });
  isolated.catalog.setNative([]);
  expect(isolated.surfaceDefaults()).toEqual({});
});

describe('feature settings defaults', () => {
  const memos = { surface: { receives: [] }, settings: { defaults: { sort: 'newest' }, schema: { type: 'object' } } };
  const cards = { surface: { receives: [] } };

  it('appear and disappear with their pack, each change announced with a new revision', () => {
    const changed = vi.fn();
    const unsubscribe = onPackCatalogChanged(changed);
    const before = getSettingsCatalog().revision;

    add({ id: 'memo-pack', features: { memos } });
    add({ id: 'card-pack', features: { cards } });
    registry.catalog.setNative(
      registry.catalog.getSnapshot().native.map((pack) =>
        pack.id !== 'card-pack'
          ? pack
          : {
              ...pack,
              features: {
                cards: {
                  ...pack.features!.cards!,
                  surface: {
                    label: 'Cards',
                    state: 'fixtures/cards.ts#state',
                    defaultVisible: false,
                  },
                },
              },
            },
      ),
    );
    expect(getSettingsCatalog().features).toEqual({ 'memo-pack/memos': memos.settings });
    expect(registry.surfaceDefaults()).toEqual({ 'card-pack/cards': false });
    expect(getSettingsCatalog().revision).toBeGreaterThan(before);
    expect(changed).toHaveBeenCalled();

    remove('memo-pack');
    expect(getSettingsCatalog().features).toEqual({});
    expect(registry.surfaceDefaults()).toEqual({ 'card-pack/cards': false });
    remove('card-pack');
    expect(getSettingsCatalog().features).toEqual({});

    // after unsubscribing, a further change tells this listener nothing
    const afterRemoving = changed.mock.calls.length;
    unsubscribe();
    add({ id: 'memo-pack', features: { memos } });
    expect(changed.mock.calls).toHaveLength(afterRemoving);
  });
});
