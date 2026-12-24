// Who a name is of, among all the packs there are: known without any of their code, and while some are switched off
import { describe, expect, it } from 'vitest';
import { defineFeature, definePack } from '../../src/define/index.ts';
import { describePack, featuresPart, oneOwnerEach, ownerOf, type CatalogPack } from '../../src/framework/index.ts';

/** A pack that declares message blocks by these names, each with the pack's own aside so that whose it is can be told */
function packWith(id: string, blocks: readonly string[], enabled = true): CatalogPack {
  const feature = defineFeature({
    description: id,
    blocks: Object.fromEntries(blocks.map((name) => [name, id === 'inputs' ? { kind: 'input' as const } : {}])),
  });
  return { manifest: describePack(definePack({ id, name: id, features: { notes: feature } }), { version: '1.0.0' }), enabled };
}
const blocks = featuresPart('blocks');
const owners = (packs: readonly CatalogPack[]) => Object.fromEntries(oneOwnerEach(packs, blocks).map(({ type, packId }) => [type, packId]));

describe('oneOwnerEach', () => {
  it('answers each name with the pack that declares it and what the pack says of it', () => {
    expect(oneOwnerEach([packWith('inputs', ['ask']), packWith('texts', ['aside'])], blocks)).toEqual([
      { type: 'ask', packId: 'inputs', declaration: { kind: 'input' } },
      { type: 'aside', packId: 'texts', declaration: {} },
    ]);
  });

  it('gives a name to the pack that runs, whichever comes first, before one that is switched off', () => {
    const off = packWith('texts', ['ask', 'aside'], false);
    const on = packWith('inputs', ['ask']);
    expect(owners([off, on])).toEqual({ ask: 'inputs', aside: 'texts' });
    expect(owners([on, off])).toEqual({ ask: 'inputs', aside: 'texts' });
  });

  it('gives a name that two packs declare which are both off to neither', () => {
    expect(owners([packWith('inputs', ['ask'], false), packWith('texts', ['ask', 'aside'], false)])).toEqual({ aside: 'texts' });
  });
});

it('ownerOf answers for one name what oneOwnerEach does, and nothing for a name nobody declares', () => {
  const packs = [packWith('inputs', ['ask']), packWith('texts', ['both'], false), packWith('notes', ['both'], false)];
  expect(ownerOf(packs, blocks, 'ask')).toEqual({ type: 'ask', packId: 'inputs', declaration: { kind: 'input' } });
  expect(ownerOf(packs, blocks, 'both')).toBeUndefined();
  expect(ownerOf(packs, blocks, 'toString')).toBeUndefined();
});
