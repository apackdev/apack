// The rows of a strip of tabs, and where a drag or a key takes one
import { describe, expect, it } from 'vitest';
import {
  moveTab,
  moveTo,
  stepTab,
  tabRows,
  type StripGroup,
  type StripTab,
  type TabMove,
  type TabTarget,
} from '../../src/design/internal/tab-rows.ts';

const tab = (id: string, group?: string, isPinned?: boolean): StripTab => ({ id, name: id, group, isPinned });
const group = (id: string, more: Partial<StripGroup> = {}): StripGroup => ({ id, name: id, color: 'blue', ...more });

/** A strip in one line: `[p] a | X(b c) d` is the pinned row, then the other, a group with its tabs in brackets */
function drawn(tabs: readonly StripTab[], groups: readonly StripGroup[]): string {
  const rows = tabRows(tabs, groups).map(({ isPinned, runs }) => {
    const words = runs.map((run) => {
      const ids = run.tabs.map(({ id }) => id).join(' ');
      return run.group ? `${run.group.id}(${ids})` : ids;
    });
    return `${isPinned ? '[p] ' : ''}${words.join(' ')}`;
  });
  return rows.join(' | ');
}

describe('the rows', () => {
  it('put a group where the first of its tabs is, and what is pinned over the others', () => {
    const groups = [group('X'), group('P', { isPinned: true })];
    const tabs = [tab('a'), tab('b', 'X'), tab('c'), tab('d', 'X'), tab('e', undefined, true), tab('f', 'P')];
    expect(drawn(tabs, groups)).toBe('[p] e P(f) | a X(b d) c');
  });

  it('leave out a group that is empty, and take a tab whose group is gone for one of none', () => {
    expect(drawn([tab('a', 'gone'), tab('b')], [group('X')])).toBe('a b');
    expect(tabRows([], [group('X')])).toEqual([]);
  });

  it('follow the group in what is pinned, whatever the tab says', () => {
    expect(drawn([tab('a', 'X', true)], [group('X')])).toBe('X(a)');
  });
});

describe('a move', () => {
  const groups = [group('X'), group('Y')];
  const tabs = [tab('a'), tab('b', 'X'), tab('c', 'X'), tab('d'), tab('e', 'Y'), tab('f')];
  const [row] = tabRows(tabs, groups);
  const after = (move: TabMove | undefined) => (move ? drawn(moveTab(tabs, move), groups) : undefined);
  const drop = (id: string, target: TabTarget) => after(moveTo(row, { id, isGroup: ['X', 'Y'].includes(id) }, target));

  it('puts a tab beside the one it is dropped on, and in its group', () => {
    expect(drawn(tabs, groups)).toBe('a X(b c) d Y(e) f');
    expect(drop('f', { tab: 'c', half: 'before' })).toBe('a X(b f c) d Y(e)');
    expect(drop('f', { tab: 'c', half: 'after' })).toBe('a X(b c f) d Y(e)');
    expect(drop('b', { tab: 'd', half: 'after' })).toBe('a X(c) d b Y(e) f');
    expect(drop('a', { end: true })).toBe('X(b c) d Y(e) f a');
    expect(drop('a', { tab: 'a', half: 'after' })).toBeUndefined();
  });

  it('puts a tab before a group, or in it, by where its label is dropped on', () => {
    expect(drop('f', { group: 'X', half: 'before' })).toBe('a f X(b c) d Y(e)');
    expect(drop('f', { group: 'X', half: 'inside' })).toBe('a X(f b c) d Y(e)');
    // The one tab of a group, dropped before it, leaves it where it was
    expect(drop('e', { group: 'Y', half: 'before' })).toBe('a X(b c) d e f');
  });

  it('moves a group with its tabs, beside another and never into it', () => {
    expect(drop('Y', { tab: 'c', half: 'before' })).toBe('a Y(e) X(b c) d f');
    expect(drop('X', { tab: 'e', half: 'after' })).toBe('a d Y(e) X(b c) f');
    expect(drop('X', { group: 'Y', half: 'inside' })).toBe('a d X(b c) Y(e) f');
    expect(drop('X', { tab: 'c', half: 'after' })).toBeUndefined();
  });

  it('brings the tabs of a group together that were not beside each other', () => {
    const apart = [tab('a', 'X'), tab('b'), tab('c', 'X')];
    const [only] = tabRows(apart, groups);
    const move = moveTo(only, { id: 'b', isGroup: false }, { group: 'X', half: 'before' })!;
    expect(drawn(moveTab(apart, move), groups)).toBe('b X(a c)');
  });
});

describe('a step of a key', () => {
  /** Steps a tab along its row until it has nowhere to go, answering the strip after each */
  function walk(tabs: StripTab[], groups: StripGroup[], id: string, by: 1 | -1): string[] {
    const seen: string[] = [];
    let now = tabs;
    for (let move = stepTab(tabRows(now, groups), id, by); move; move = stepTab(tabRows(now, groups), id, by)) {
      now = moveTab(now, move);
      seen.push(drawn(now, groups));
      if (seen.length > 20) throw new Error(`It never arrives: ${seen.join(', ')}`);
    }
    return seen;
  }
  const tabs = () => [tab('a'), tab('b', 'X'), tab('c', 'X'), tab('d')];

  it('takes a tab through the group beside it and out at its other end', () => {
    expect(walk(tabs(), [group('X')], 'a', 1)).toEqual(['X(a b c) d', 'X(b a c) d', 'X(b c a) d', 'X(b c) a d', 'X(b c) d a']);
    expect(walk(tabs(), [group('X')], 'd', -1)).toEqual(['a X(b c d)', 'a X(b d c)', 'a X(d b c)', 'a d X(b c)', 'd a X(b c)']);
  });

  it('goes over a group that is folded', () => {
    const folded = [group('X', { isCollapsed: true })];
    expect(walk(tabs(), folded, 'a', 1)).toEqual(['X(b c) a d', 'X(b c) d a']);
    expect(walk(tabs(), folded, 'd', -1)).toEqual(['a d X(b c)', 'd a X(b c)']);
  });

  it('stays in its row', () => {
    const pinned = [tab('p', undefined, true), tab('q', undefined, true), tab('a')];
    expect(walk(pinned, [], 'p', 1)).toEqual(['[p] q p | a']);
    expect(stepTab(tabRows(pinned, []), 'a', -1)).toBeUndefined();
  });
});
