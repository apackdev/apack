import { describe, expect, it } from 'vitest';
import { _parseContentIndex } from '../../src/content/content-index.ts';

const entry = { key: 'memos', identity: ['title'], count: 3, items: [{ key: 'memo-one', description: 'A memo', childCount: 2 }] };
const index = { version: 1, packId: 'fixture-pack', entries: [entry, { key: 'notes', count: 0, items: [] }] };

describe('the index of compiled content', () => {
  it('is what a build wrote', () => {
    expect(_parseContentIndex(index)).toEqual(index);
  });

  it.each<[string, unknown, RegExp]>([
    ['nothing', null, /isn't the index/],
    ['one of another version', { ...index, version: 2 }, /isn't the index/],
    ['one that names no pack', { ...index, packId: undefined }, /isn't the index/],
    ['one with a name no pack can have', { ...index, packId: '../other' }, /isn't the index/],
    ['one without entries', { ...index, entries: undefined }, /isn't the index/],
    ['a key that is a list', { ...index, entries: [entry, [entry]] }, /entries\.1/],
    ['an entry without its key', { ...index, entries: [{ ...entry, key: '' }] }, /entries\.0/],
    ['a count that counts nothing', { ...index, entries: [{ ...entry, count: -1 }] }, /entries\.0/],
    ['items that are no list', { ...index, entries: [{ ...entry, items: {} }] }, /entries\.0/],
    ['an item without its name', { ...index, entries: [{ ...entry, items: [{ description: 'A memo' }] }] }, /entries\.0/],
    ['an item with half a child', { ...index, entries: [{ ...entry, items: [{ key: 'one', childCount: 0.5 }] }] }, /entries\.0/],
    ['an identity that is no list of fields', { ...index, entries: [{ ...entry, identity: [1] }] }, /entries\.0/],
    ['a key twice', { ...index, entries: [entry, entry] }, /"memos" twice/],
  ])('is refused as %s', (_, raw, problem) => {
    expect(() => _parseContentIndex(raw)).toThrow(problem);
  });
});
