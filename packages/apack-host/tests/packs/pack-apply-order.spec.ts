import { createNativePackTestRegistry } from '@apackdev/host/testing';
// A pack's content may reference what a pack it depends on written, so it has to apply after it. Discovery
// order is readdirSync's, which is alphabetical at best and says nothing about what depends on what.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packContentOrder } from '../../src/packs/discovery.ts';

const pack = (id: string, ...deps: string[]) => ({
  id,
  dependencies: deps.length ? Object.fromEntries(deps.map((d) => [d, '^1.0.0'])) : undefined,
});
const ids = (packs: Array<{ id: string }>) => packs.map((p) => p.id);

/** What the warning said: no app is bound in this spec, so the logger writes to the console */
function captureWarnings(): () => string {
  const lines: string[] = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => void lines.push(args.join(' ')));
  return () => lines.join('\n');
}
afterEach(() => vi.restoreAllMocks());

describe('the order external packs content in', () => {
  it('puts a pack after the one it depends on, whichever way round they were found', () => {
    expect(ids(packContentOrder([pack('b', 'a'), pack('a')]))).toEqual(['a', 'b']);
    expect(ids(packContentOrder([pack('a'), pack('b', 'a')]))).toEqual(['a', 'b']);
  });

  it('follows a chain all the way down', () => {
    expect(ids(packContentOrder([pack('c', 'b'), pack('b', 'a'), pack('a')]))).toEqual(['a', 'b', 'c']);
  });

  it('content a shared dependency once, before both of the packs that name it', () => {
    const order = ids(packContentOrder([pack('d', 'b', 'c'), pack('b', 'a'), pack('c', 'a'), pack('a')]));

    expect(order).toHaveLength(4);
    expect(order[0]).toBe('a');
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('d'));
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'));
  });

  // A pack not in the list is either one the caller isn't acting on, or one that isn't installed — which
  // was reported when the pack declaring it was installed. Neither can be ordered against
  it('ignores a dependency that is not one of the packs given', () => {
    expect(ids(packContentOrder([pack('b', 'default-setup', 'never-installed'), pack('a')]))).toEqual(['b', 'a']);
  });

  it('leaves packs with nothing between them in the order they were found', () => {
    expect(ids(packContentOrder([pack('c'), pack('a'), pack('b')]))).toEqual(['c', 'a', 'b']);
  });

  it('still content every pack in a cycle, once, and says which packs are in it', () => {
    const warnings = captureWarnings();

    const order = ids(packContentOrder([pack('a', 'b'), pack('b', 'a'), pack('c')]));

    expect(order.sort()).toEqual(['a', 'b', 'c']);
    expect(warnings()).toContain('a -> b -> a');
  });

  it('is unbothered by a pack that depends on itself', () => {
    captureWarnings();
    expect(ids(packContentOrder([pack('a', 'a')]))).toEqual(['a']);
  });
});

// The order is only useful if the registry actually applies it. It orders every installed external pack
// and narrows afterwards, so a subset's order agrees with the whole — and it does that once per pack set,
// because the sort reports a dependency cycle and acting on one pack shouldn't re-log a cycle between two
// others.
describe('the order the registry hands out', () => {
  const origin = (id: string, ...deps: string[]) => ({
    declarationRevision: 'fixture-revision',
    id,
    name: id,
    version: '1.0.0',
    dir: `/packs/${id}`,
    manifest: { name: id, version: '1.0.0', ...pack(id, ...deps) },
  });

  it('puts a dependency before the pack that names it, whichever order they registered in', () => {
    const registry = createNativePackTestRegistry();
    registry.registerPack({ id: 'dependent' }, origin('dependent', 'provider'));
    registry.registerPack({ id: 'provider' }, origin('provider'));

    expect(registry.packMigrationTargets('pack').map((t) => t.packId)).toEqual(['provider', 'dependent']);

    // ...and a pack registered after that order was worked out is in the next one
    registry.registerPack({ id: 'later' }, origin('later', 'dependent'));
    expect(registry.packMigrationTargets('pack').map((t) => t.packId)).toEqual(['provider', 'dependent', 'later']);

    registry.unregisterPack('dependent');
    expect(registry.packMigrationTargets('pack').map((t) => t.packId)).toEqual(['provider', 'later']);
  });

  it('keeps that order in a subset, and reports a cycle once per pack set rather than per call', () => {
    const warnings = captureWarnings();
    const registry = createNativePackTestRegistry();
    registry.registerPack({ id: 'a' }, origin('a', 'b'));
    registry.registerPack({ id: 'b' }, origin('b', 'a'));
    registry.registerPack({ id: 'c' }, origin('c'));

    // Acting on one pack, as activation and reload do, three times over
    for (let i = 0; i < 3; i++) expect(registry.packMigrationTargets('pack', ['c']).map((t) => t.packId)).toEqual(['c']);

    expect(warnings().match(/depend on each other/g) ?? []).toHaveLength(1);
  });
});
