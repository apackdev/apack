// The test runtime's stand-in for the registered packs: what a test puts in testPacks is found first, then what the
// registry the runtime was started with holds
import { _appSettingsDefinition } from '../../src/define/app-settings.ts';
import { resolveName } from '../../src/ids/index.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { testPacks, testPacksView } from '../../src/testing/packs.ts';
import type { PackRegistryView } from '../../src/runtime/packs-view.ts';
import type { BlockDefinition } from '../../src/blocks/types.ts';

const block = (type: string, aside: string): BlockDefinition => ({ type, kind: 'display', be: { generateAsideText: () => aside } });
const registeredNote = block('note', 'Registered');
const registered: PackRegistryView = {
  ...testPacksView(),
  designation: (role) => (role === 'agents' ? resolveName('test/agents') : undefined),
  block: (type) => (type === 'note' ? registeredNote : undefined),
  blocks: () => [registeredNote],
  getRegisteredServices: () => ({ memos: 'registered' }),
  appliers: (packId) => (packId === 'memo-pack' ? [{ key: 'memos', apply: () => ({ created: 0, updated: 0, skipped: 0 }) }] : []),
};
afterEach(() => testPacks.clear());

describe('testPacksView', () => {
  it("finds the registry's extensions when the test put none", () => {
    const view = testPacksView(registered);
    expect(view.designation('agents')).toBe('test/agents');
    expect(view.blocks()).toEqual([registeredNote]);
    expect(view.getRegisteredServices()).toEqual({ memos: 'registered' });
    expect(view.appliers('memo-pack').map((s) => s.key)).toEqual(['memos']);
  });

  it('finds what the test put first, and the rest of the registry after it', () => {
    const ownNote = block('note', 'Own');
    const ownTick = block('tick', 'Tick');
    testPacks.blocks.set('note', ownNote);
    testPacks.blocks.set('tick', ownTick);
    testPacks.designations.set('agents', 'test-agents');
    testPacks.services.set('memos', 'mocked');
    testPacks.appliers.set('memo-pack', []);

    const view = testPacksView(registered);
    expect(view.block('note')).toBe(ownNote);
    expect(view.blocks()).toEqual([ownNote, ownTick]);
    expect(view.designation('agents')).toBe('test-agents');
    expect(view.getRegisteredServices()).toEqual({ memos: 'mocked' });
    expect(view.appliers('memo-pack')).toEqual([]);

    testPacks.clear();
    expect(view.block('note')).toBe(registeredNote);
  });

  it('is empty without a registry', () => {
    const view = testPacksView();
    expect(view.blocks()).toEqual([]);
    expect(view.designation('agents')).toBeUndefined();
    expect(view.settingsCatalog()).toEqual({ revision: 0, app: _appSettingsDefinition, packs: {}, features: {} });
    expect(view.onCatalogChanged(() => {})).toBeTypeOf('function');
  });
});
