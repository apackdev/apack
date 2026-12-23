// What the packs declare, as a window reads it: found in what the host last told it, without one of their modules
import { describe, expect, it } from 'vitest';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackManifest } from '@apackdev/pack-format';
import { defineFeature, definePack } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import { eventContractsFixture } from '../packs/runtime/build-fixture.ts';
import { createContributionCatalog } from '../../src/packs/catalog.ts';
import { createWindowPackCatalog } from '../../src/fe/pack-catalog.ts';
import type { DeclaredPacksView } from '../../src/features/packs/asks.ts';
import { dslDefinitions } from '../../src/packs/catalog-dsl.ts';
import type { DslDefinitions } from '../../src/packs/catalog-types.ts';

const unfollowed = () => () => {};

/**
 * The host's catalog, and a window's read of it: `publish` tells the window what it holds, as the wire carries it, and
 * the definitions to each follow of them that `definitions` has going
 */
function fixture() {
  const catalog = createContributionCatalog({ schema: { type: 'object' }, defaults: {} });
  let next: ((packs: DeclaredPacksView) => void) | undefined;
  const definitions = new Set<(told: DslDefinitions) => void>();
  const reader = createWindowPackCatalog({
    catalog(told) {
      next = told;
      return () => {};
    },
    dslDefinitions(told) {
      definitions.add(told);
      return () => definitions.delete(told);
    },
  });
  reader.connect().catch(() => {});
  const publish = (running: DeclaredPacksView['running'] = []) => {
    const { native, packs, problems, sourcePacks } = catalog.getSnapshot();
    const frame: DeclaredPacksView = JSON.parse(JSON.stringify({ native, packs, problems, sourcePacks, running }));
    next!(frame);
    for (const told of definitions) told(dslDefinitions(catalog.getSnapshot()));
    return frame;
  };
  return { reader, catalog, definitions, publish };
}

/** An installed pack's build, of a directory that holds none of its modules */
const installed = (manifest: PackManifest, { enabled = false, ...extra }: { enabled?: boolean; [key: string]: unknown } = {}) => ({
  dir: `/no-executable-pack/${manifest.id}`,
  enabled,
  snapshot: {
    format: PACK_SNAPSHOT_FORMAT,
    declarationRevision: _declarationRevision(manifest),
    manifest,
    eventContracts: eventContractsFixture(manifest),
    types: { entities: {}, relKinds: {}, roles: {} },
    entityDestinations: {},
    facades: {},
    ...extra,
  },
});

const source = (manifest: PackManifest) => ({
  dir: `/no-authored-modules/${manifest.id}`,
  manifest,
  declarationRevision: _declarationRevision(manifest),
});

describe('window declaration catalog', () => {
  it('finds the same declarations in what it was told as the host does in its own', () => {
    const { reader, catalog, publish } = fixture();
    const references = {
      types: { memo: { category: 'memos', icon: 'NotebookText', svgElements: [] } },
      categories: { memos: { label: 'Memos', icon: 'NotebookText', useItems: 'never.ts#useItems' } },
    };
    const extensions = {
      textEditor: { suggestions: { extensions: { mention: 'never.ts#Mention' } } },
      artifacts: { memo: { icon: 'FileText', fe: 'never.vue' } },
      blocks: { reply: { kind: 'input' as const, fe: 'never.vue', be: 'never.ts#backend' } },
      dsl: { rows: { entry: 'missing/types.ts', targets: ['monaco' as const], prefix: 'row:' } },
      steps: {
        memo: {
          node: { label: 'Memo', defaults: { tags: ['draft'] } },
          fe: { nodeConfig: { icon: 'Box', category: 'data' as const, connectionRules: { inputs: 1, outputs: 1 } } },
        },
      },
    };
    const features = {
      memos: { description: 'Feature declaration fixture.', references, surface: { label: 'Memos', state: 'never.ts' } },
    };
    const dslDefinitions = { rows: 'declare module "@app/defs/rows" { export interface Row { id: string } }' };
    catalog.setNative([
      {
        id: 'native-pack',
        ...extensions,
        dslDefinitions,
        features,
        eventContracts: { memos: { system: { incoming: ['START'], outgoing: ['DONE'] }, surface: { receives: ['DONE'] } } },
      },
    ]);
    const manifest = { id: 'installed-pack', name: 'Installed', version: '1.0.0', extensions, features };
    catalog.replace([installed(manifest, { dslDefinitions, entityDestinations: { Action: 'memos' } })]);
    catalog.setSources([source({ ...manifest, id: 'source-pack' })]);
    reader.catalog.dsl();
    publish();

    expect(reader.surfaces()).toEqual(catalog.surfaces());
    for (const kind of ['references', 'frontend', 'steps', 'artifacts', 'blocks', 'dsl', 'events'] as const) {
      const entries = reader.catalog[kind]();
      expect(entries.length, kind).toBeGreaterThan(0);
      expect(entries, kind).toEqual(catalog[kind]());
    }
    expect(reader.surfaces()).toMatchObject([
      { featureRef: 'native-pack/memos', origin: 'native', enabled: true },
      { featureRef: 'installed-pack/memos', origin: 'installed', enabled: false, opens: ['Action'] },
      { featureRef: 'source-pack/memos', origin: 'source' },
    ]);
  });

  it('lists what the packs that run offer the whole window, by feature', () => {
    const { reader, catalog, publish } = fixture();
    const palette = [{ id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'CARD.NEW' } }] as const;
    const board = defineFeature({
      description: 'A board',
      search: () => [],
      surface: { label: 'Board', icon: 'Kanban', state: './fe/state.ts', canvas: './fe/canvas.vue', palette },
    });
    const reminders = defineFeature({ description: 'Reminders', attention: () => [] });
    const mine = definePack({ id: 'mine', name: 'Mine', features: { board, reminders } });
    const version = '1.0.0';
    catalog.replace([
      installed({ id: 'mine', name: 'Mine', version, definition: describePack(mine, { version }) }),
      // One written as an `apack.json` has no word for any of it
      installed({ id: 'older', name: 'Older', version, features: { memos: { description: 'Memos.' } } }),
    ]);
    const running = (id: string) => ({ id, name: id, version }) as DeclaredPacksView['running'][number];

    expect(reader.offers()).toEqual([]);
    publish([running('older')]);
    expect(reader.offers()).toEqual([]);
    publish([running('older'), running('mine')]);
    expect(reader.offers()).toEqual([
      { ref: 'mine/board', label: 'Board', palette, isSearched: true, hasAttention: false },
      { ref: 'mine/reminders', label: 'reminders', palette: [], isSearched: false, hasAttention: true },
    ]);
  });

  it('holds what it was told frozen and its own, and looks each kind up once per change', () => {
    const { reader, catalog, publish } = fixture();
    const native = (label: string) => [
      { id: 'native', artifacts: { preview: { icon: label } }, blocks: { reply: { kind: 'input' as const } } },
    ];
    catalog.setNative(native('FileText'));
    const frame = publish();
    const artifacts = reader.catalog.artifacts();
    Object.assign(frame.native[0]!, { id: 'changed by its sender' });
    expect(reader.declared()?.native[0]!.id).toBe('native');
    expect(Reflect.set(artifacts[0]!.declaration, 'icon', 'Changed')).toBe(false);
    expect(reader.catalog.artifacts()).toBe(artifacts);

    catalog.setNative(native('Notebook'));
    publish();
    expect(reader.catalog.artifacts()[0]!.declaration.icon).toBe('Notebook');
    expect(artifacts[0]!.declaration.icon).toBe('FileText');
  });

  it('is sent the definitions of scripts from the first time something asks for them, and again on each connection', () => {
    const { reader, catalog, definitions, publish } = fixture();
    const build = (...texts: [memos: string, notes: string]) => {
      const extensions = { dsl: { memo: { entry: 'types.ts', targets: ['monaco' as const] } } };
      catalog.replace(
        ['memos', 'notes'].map((id, i) =>
          installed({ id, name: id, version: '1.0.0', extensions }, { dslDefinitions: { memo: texts[i] } }),
        ),
      );
    };
    const known = () => reader.catalog.dsl().map((entry) => [entry.packId, entry.definitions]);
    let told = 0;
    reader.catalog.subscribe(() => told++);
    build('first', 'other');
    publish();
    expect([definitions.size, told]).toEqual([0, 1]);

    expect(known()).toEqual([
      ['memos', undefined],
      ['notes', undefined],
    ]);
    expect([definitions.size, told]).toEqual([1, 1]);
    publish();
    const first = [
      ['memos', 'first'],
      ['notes', 'other'],
    ];
    expect(known()).toEqual(first);
    expect([definitions.size, told]).toEqual([1, 3]);

    reader.disconnect();
    expect([definitions.size, told]).toEqual([0, 4]);
    expect(known()).toEqual(first);
    build('second', 'other');
    reader.connect().catch(() => {});
    publish();
    expect(known()[0]).toEqual(['memos', 'second']);
    expect(definitions.size).toBe(1);
  });

  it('keeps what it holds while disconnected, and says it is', () => {
    const { reader, catalog, publish } = fixture();
    catalog.setNative([{ id: 'native', blocks: { reply: { kind: 'input' } } }]);
    publish([{ id: 'native', name: 'Native', version: '1.0.0' } as DeclaredPacksView['running'][number]]);
    reader.disconnect();
    expect(reader.status()).toBe('disconnected');
    expect(reader.catalog.blocks()).toHaveLength(1);
    expect(reader.running().map(({ id }) => id)).toEqual(['native']);
  });

  it("has the host's own surfaces and events before it is ever connected, without importing their modules", () => {
    const native = {
      id: 'host',
      features: { settings: { description: 'Host settings.', surface: { label: 'Settings', state: 'never.ts' } } },
      eventContracts: { settings: { surface: { receives: ['OPENED'] } } },
    };
    const reader = createWindowPackCatalog({ catalog: unfollowed, dslDefinitions: unfollowed }, [native]);
    native.features.settings.surface.label = 'mutated';
    expect(reader.status()).toBe('loading');
    expect(reader.surfaces()).toMatchObject([
      { featureRef: 'host/settings', origin: 'native', enabled: true, declaration: { label: 'Settings' } },
    ]);
    expect(reader.catalog.events()).toMatchObject([{ featureRef: 'host/settings' }]);
    expect(reader.surfaces()).toBe(reader.surfaces());
    expect(Reflect.set(reader.surfaces()[0]!.declaration, 'label', 'changed')).toBe(false);
    expect([reader.declared(), reader.running(), reader.catalog.blocks()]).toEqual([undefined, [], []]);
  });

  it("refuses the host's own declarations when they are invalid", () => {
    expect(() =>
      createWindowPackCatalog({ catalog: unfollowed, dslDefinitions: unfollowed }, [
        {
          id: 'host',
          features: { shell: { description: 'Shell.' } },
          eventContracts: { shell: { system: { incoming: ['A', 'A'], outgoing: [] } } },
        },
      ]),
    ).toThrow('unique');
    expect(() =>
      createWindowPackCatalog({ catalog: unfollowed, dslDefinitions: unfollowed }, [
        { id: 'host', entityDestinations: { Action: 'missing' } },
      ]),
    ).toThrow('Entity destination "Action" names feature "missing"');
  });
});
