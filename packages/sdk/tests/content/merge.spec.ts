// What becomes of an item, for each state that it, its row and what is known of it can be in.
import { describe, expect, it, vi } from 'vitest';
import { resolve, type MergeInput, type Resolution } from '../../src/content/merge.ts';

const applied = { entityType: 'Memo', contentHash: 'v1', parts: { body: 'aaaa' } };
const live = { contentHash: 'v1' };
const trashed = { ...live, trashed: true };

type Case = [what: string, input: Omit<MergeInput, 'isEdited'>, isEdited: boolean, expected: Resolution];

describe('an item, as the pack is followed', () => {
  it.each<Case>([
    ['that was never there', { incoming: 'v1' }, false, 'create'],
    ['whose row the user deleted', { applied, incoming: 'v2' }, false, 'deleted'],
    ['whose row the user threw into the trash', { applied, incoming: 'v2', live: trashed }, false, 'deleted'],
    ['that the row has already', { applied, incoming: 'v1', live }, false, 'unchanged'],
    ['that the pack changed', { applied, incoming: 'v2', live }, false, 'update'],
    ['that both changed', { applied, incoming: 'v2', live }, true, 'edited'],
    ['whose format makes no hash', { applied, live }, false, 'update'],
    ['of which nothing is recorded', { incoming: 'v2', live }, true, 'update'],
    ['with the identity of a row of the user’s', { incoming: 'v1', live: {} }, false, 'user-owned'],
    ['whose row the user made their own', { applied, incoming: 'v2', live: {} }, false, 'user-owned'],
  ])('%s', (_what, input, isEdited, expected) => {
    expect(resolve({ ...input, isEdited: () => isEdited })).toBe(expected);
  });
});

describe('an item that the user imports', () => {
  it.each<Case>([
    ['where there is none', { incoming: 'v1', mode: 'keep-existing' }, false, 'create'],
    ['to keep the row there is', { incoming: 'v2', live, mode: 'keep-existing' }, false, 'kept'],
    ['to keep what they threw away where it is', { incoming: 'v2', live: trashed, mode: 'keep-existing' }, false, 'deleted'],
    ['in place of the row there is', { incoming: 'v2', live, mode: 'replace-on-collision' }, false, 'update'],
    ['in place of the same one, which they may have changed', { incoming: 'v1', live, mode: 'replace-on-collision' }, true, 'update'],
    ['in place of the one in the trash', { incoming: 'v1', live: trashed, mode: 'replace-on-collision' }, false, 'update'],
    ['in place of a row of their own', { incoming: 'v1', live: {}, mode: 'replace-on-collision' }, false, 'update'],
    ['once all there was is deleted', { incoming: 'v1', mode: 'wipe-and-replace' }, false, 'create'],
  ])('%s', (_what, input, isEdited, expected) => {
    expect(resolve({ ...input, isEdited: () => isEdited })).toBe(expected);
  });
});

it('reads the row only where that decides, which is for no item that is as it was', () => {
  const isEdited = vi.fn(() => false);
  resolve({ applied, incoming: 'v1', live, isEdited });
  resolve({ applied, incoming: 'v2', isEdited });
  resolve({ incoming: 'v1', live: {}, isEdited });
  resolve({ incoming: 'v2', live, mode: 'replace-on-collision', isEdited });
  expect(isEdited).not.toHaveBeenCalled();
});
