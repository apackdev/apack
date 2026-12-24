// The test runtime's stand-in for the registered packs: what a test puts in testPacks is found first, then what the
// registry the runtime was started with holds
import { resolveName } from '../../src/ids/index.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { testPacks, testPacksView } from '../../src/testing/packs.ts';
import type { PackRegistryView } from '../../src/runtime/packs-view.ts';
import type { ArtifactDefinition } from '../../src/artifacts/types.ts';

const artifact = (type: string, label: string) => ({ type, fe: { label } }) as unknown as ArtifactDefinition;
const registeredNote = artifact('note', 'Registered');
const registered: PackRegistryView = {
  ...testPacksView(),
  designation: (role) => (role === 'agents' ? resolveName('test/agents') : undefined),
  artifact: (type) => (type === 'note' ? registeredNote : undefined),
  artifacts: () => [registeredNote],
  getRegisteredServices: () => ({ memos: 'registered' }),
  appliers: (packId) => (packId === 'memo-pack' ? [{ key: 'memos', apply: () => ({ created: 0, updated: 0, skipped: 0 }) }] : []),
};
afterEach(() => testPacks.clear());

describe('testPacksView', () => {
  it("finds the registry's extensions when the test put none", () => {
    const view = testPacksView(registered);
    expect(view.designation('agents')).toBe('test/agents');
    expect(view.artifacts()).toEqual([registeredNote]);
    expect(view.getRegisteredServices()).toEqual({ memos: 'registered' });
    expect(view.appliers('memo-pack').map((s) => s.key)).toEqual(['memos']);
  });

  it('finds what the test put first, and the rest of the registry after it', () => {
    const ownNote = artifact('note', 'Own');
    const ownTick = artifact('tick', 'Tick');
    testPacks.artifacts.set('note', ownNote);
    testPacks.artifacts.set('tick', ownTick);
    testPacks.designations.set('agents', 'test-agents');
    testPacks.services.set('memos', 'mocked');
    testPacks.appliers.set('memo-pack', []);

    const view = testPacksView(registered);
    expect(view.artifact('note')).toEqual(ownNote);
    expect(view.artifacts()).toEqual([ownNote, ownTick]);
    expect(view.designation('agents')).toBe('test-agents');
    expect(view.getRegisteredServices()).toEqual({ memos: 'mocked' });
    expect(view.appliers('memo-pack')).toEqual([]);

    testPacks.clear();
    expect(view.artifact('note')).toBe(registeredNote);
  });

  it('is empty without a registry', () => {
    const view = testPacksView();
    expect(view.artifacts()).toEqual([]);
    expect(view.designation('agents')).toBeUndefined();
    expect(view.settingsCatalog()).toEqual({
      revision: 0,
      app: { schema: { type: 'object' }, defaults: {} },
      packs: {},
      features: {},
      dependencies: {},
    });
    expect(view.onCatalogChanged(() => {})).toBeTypeOf('function');
  });
});
