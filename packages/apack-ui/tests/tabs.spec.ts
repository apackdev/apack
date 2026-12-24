// The open tabs of a strip through what a person and a program do to them: which one comes up, what stays where, what is
// opened again, and what is stored
import { describe, expect, it, vi } from 'vitest';
import type { SurfaceStorage } from '@apackdev/sdk/fe';
import {
  changeGroup,
  changeTab,
  closeTabs,
  dropTabs,
  groupTab,
  keepTab,
  loadTabs,
  moveTabs,
  nextGroupName,
  noTabs,
  openTab,
  reopenTab,
  saveTabs,
  showTab,
  ungroupTabs,
  type OpenTab,
  type Tabs,
} from '../src/tabs.ts';
import { drawnTabs } from './_support/drawn-tabs.ts';

it('calls a new group by the first number that is free', () => {
  expect(nextGroupName([])).toBe('Group 1');
  expect(nextGroupName([{ name: 'Group 1' }, { name: 'Reading' }, { name: 'Group 3' }])).toBe('Group 2');
});

interface FileTab extends OpenTab {
  path?: string;
}

const tab = (id: string, more: Partial<FileTab> = {}): FileTab => ({ id, ...more });
const preview = (id: string) => tab(id, { isPreview: true });

/** Tabs opened one after the other, so the last is up */
const opened = (...tabs: (string | FileTab)[]): Tabs<FileTab> =>
  tabs.reduce<Tabs<FileTab>>((state, one) => openTab(state, typeof one === 'string' ? tab(one) : one), noTabs());

/** The strip in one line with what is up: `a X(b c) ^c` */
const drawn = ({ tabs, groups, active }: Tabs<FileTab>): string => `${drawnTabs(tabs, groups)}${active ? ` ^${active}` : ''}`;

const inGroup = (state: Tabs<FileTab>, group: string, [first, ...others]: string[]) =>
  others.reduce(
    (now, id) => moveTabs(now, { id, isGroup: false, before: undefined, group, isPinned: false }),
    groupTab(state, first, { id: group, name: group }),
  );

describe('opening', () => {
  it('puts a tab at the end and brings it up, and brings one that is open up where it is', () => {
    expect(drawn(opened('a', 'b', 'c'))).toBe('a b c ^c');
    expect(drawn(opened('a', 'b', 'c', 'a'))).toBe('a b c ^a');
  });

  it('takes what is new of a tab that is open, and leaves its group and its pin', () => {
    const state = inGroup(opened('a', 'b'), 'X', ['a']);
    const again = openTab(state, tab('a', { path: '/a.ts' }));
    expect(again.tabs[0]).toMatchObject({ path: '/a.ts', group: 'X' });
    expect(openTab(again, tab('a')).tabs[0], 'and what is not given of it stays').toMatchObject({ path: '/a.ts' });
  });

  it('has one preview at a time, which goes when the next is opened', () => {
    expect(drawn(opened('a', preview('b'), preview('c')))).toBe('a c ^c');
    expect(drawn(opened('a', preview('b'), 'c')), 'a tab that is to stay takes no other away').toBe('a b c ^c');
  });

  it.each<[string, (state: Tabs<FileTab>) => Tabs<FileTab>]>([
    ['it is kept', (state) => keepTab(state, 'b')],
    ['it is opened to stay', (state) => openTab(state, tab('b'))],
    ['it is pinned', (state) => moveTabs(state, { id: 'b', isGroup: false, before: undefined, group: undefined, isPinned: true })],
    ['it is put in a group', (state) => groupTab(state, 'b', { id: 'X', name: 'X' })],
  ])('keeps a preview once %s', (_when, keep) => {
    const kept = openTab(keep(opened('a', preview('b'))), preview('c'));
    expect(kept.tabs.map(({ id }) => id)).toContain('b');
    expect(openTab(kept, preview('b')).tabs.find(({ id }) => id === 'b')?.isPreview, 'opened as one again it stays kept').toBeFalsy();
  });
});

describe('closing', () => {
  it('brings up the tab that was up before', () => {
    const state = showTab(showTab(opened('a', 'b', 'c', 'd'), 'a'), 'c');
    expect(drawn(closeTabs(state, ['c']))).toBe('a b d ^a');
    expect(drawn(closeTabs(state, ['c', 'a'])), 'of those that are left').toBe('b d ^d');
    expect(drawn(closeTabs(state, ['a'])), 'and leaves the one that is up').toBe('b c d ^c');
    expect(drawn(closeTabs(state, ['a', 'b', 'c', 'd']))).toBe('');
  });

  it('brings up the tab beside where that is asked for, as they are drawn', () => {
    const state = showTab(inGroup(opened('a', 'b', 'c', 'd'), 'X', ['a', 'c']), 'c');
    expect(drawn(state)).toBe('X(a c) b d ^c');
    expect(drawn(closeTabs(state, ['c'], 'beside'))).toBe('X(a) b d ^b');
    expect(drawn(closeTabs(state, ['c', 'b', 'd'], 'beside'))).toBe('X(a) ^a');
  });

  it('takes a group away with the last of its tabs', () => {
    const state = inGroup(opened('a', 'b', 'c'), 'X', ['a', 'b']);
    expect(closeTabs(state, ['a']).groups).toHaveLength(1);
    expect(closeTabs(state, ['a', 'b']).groups).toEqual([]);
  });
});

describe('what a tab shows is gone', () => {
  it('brings up the tab beside, whatever was up before', () => {
    const state = showTab(showTab(opened('a', 'b', 'c', 'd'), 'a'), 'c');
    expect(drawn(dropTabs(state, ['c']))).toBe('a b d ^d');
    expect(drawn(dropTabs(state, ['c', 'd']))).toBe('a b ^b');
  });

  it('brings up the tab that was up before where that is asked for', () => {
    const state = showTab(showTab(opened('a', 'b', 'c', 'd'), 'a'), 'c');
    expect(drawn(dropTabs(state, ['c'], 'seen'))).toBe('a b d ^a');
  });

  it('is never opened again', () => {
    const closed = closeTabs(opened('a', 'b', 'c'), ['b']);
    expect(drawn(reopenTab(dropTabs(closed, ['b'])))).toBe('a c ^c');
    expect(drawn(reopenTab(dropTabs(opened('a', 'b'), ['b'])))).toBe('a ^a');
  });
});

describe('opening again', () => {
  it('puts back what was closed last, where it was, one at a time', () => {
    const closed = closeTabs(closeTabs(opened('a', 'b', 'c', 'd'), ['a']), ['b', 'c']);
    expect(drawn(closed)).toBe('d ^d');
    const once = reopenTab(closed);
    expect(drawn(once)).toBe('c d ^c');
    expect(drawn(reopenTab(once))).toBe('b c d ^b');
    expect(drawn(reopenTab(reopenTab(once)))).toBe('a b c d ^a');
    expect(drawn(reopenTab(reopenTab(reopenTab(once)))), 'and nothing once nothing is left').toBe('a b c d ^a');
  });

  it('puts a tab back in its group, and the group back where it went', () => {
    const state = changeGroup(inGroup(opened('a', 'b', 'c'), 'X', ['a', 'b']), 'X', { color: 'pink' });
    const back = reopenTab(reopenTab(closeTabs(state, ['a', 'b'])));
    expect(drawn(back)).toBe('X(a b) c ^a');
    expect(back.groups).toEqual(state.groups);
  });

  it('puts a tab back into the row its group is in by now, where it stays without the group', () => {
    const unpinned = inGroup(opened('a', 'b', 'c'), 'X', ['a', 'b']);
    const pinned = changeGroup(unpinned, 'X', { isPinned: true });
    const backAfter = (state: Tabs<FileTab>, isPinned: boolean) =>
      drawn(ungroupTabs(reopenTab(changeGroup(closeTabs(state, ['a']), 'X', { isPinned })), 'X'));
    expect(backAfter(unpinned, true)).toBe('[p] a b | c ^a');
    expect(backAfter(pinned, false)).toBe('a b c ^a');
  });

  it('opens a tab as it is by now, where what it shows moved while it was closed', () => {
    const closed = closeTabs(opened(tab('a', { path: '/a.ts' }), 'b'), ['a']);
    const back = reopenTab(changeTab(closed, 'a', { path: '/moved/a.ts' }));
    expect(back.tabs[0]).toMatchObject({ id: 'a', path: '/moved/a.ts' });
  });

  it('leaves out one that was opened otherwise since', () => {
    expect(drawn(reopenTab(openTab(closeTabs(opened('a', 'b'), ['a']), tab('a'))))).toBe('b a ^a');
  });
});

describe('moving and grouping', () => {
  it('pins a group with its tabs, which stay pinned without it', () => {
    const state = inGroup(opened('a', 'b', 'c'), 'X', ['b', 'c']);
    const byMenu = changeGroup(state, 'X', { isPinned: true });
    const byDrag = moveTabs(state, { id: 'X', isGroup: true, before: undefined, group: undefined, isPinned: true });
    for (const pinned of [byMenu, byDrag]) {
      expect(drawn(pinned)).toBe('[p] X(b c) | a ^c');
      expect(drawn(ungroupTabs(pinned, 'X'))).toBe('[p] b c | a ^c');
    }
  });

  it('takes a tab out of one group and into another, and an empty group away', () => {
    const state = inGroup(inGroup(opened('a', 'b', 'c'), 'X', ['a']), 'Y', ['b']);
    const moved = moveTabs(state, { id: 'a', isGroup: false, before: undefined, group: 'Y', isPinned: false });
    expect(drawn(moved)).toBe('Y(b a) c ^c');
    expect(moved.groups.map(({ id }) => id)).toEqual(['Y']);
  });

  it('leaves everything where it is drawn when a group goes, or the first of its tabs does', () => {
    const state = inGroup(opened('a', 'b', 'c'), 'X', ['a', 'c']);
    expect(drawn(state)).toBe('X(a c) b ^c');
    expect(drawn(ungroupTabs(state, 'X'))).toBe('a c b ^c');
    expect(drawn(closeTabs(state, ['a']))).toBe('X(c) b ^c');
    expect(drawn(groupTab(state, 'c', { id: 'Y', name: 'Y' }))).toBe('X(a) Y(c) b ^c');
  });

  it('makes a group in the row its tab is in, of another colour than the one before', () => {
    const pinned = moveTabs(opened('a', 'b'), { id: 'a', isGroup: false, before: undefined, group: undefined, isPinned: true });
    const state = groupTab(groupTab(pinned, 'a', { id: 'X', name: 'First' }), 'b', { id: 'Y', name: 'Second' });
    expect(drawn(state)).toBe('[p] X(a) | Y(b) ^b');
    expect(state.groups[0].color).not.toBe(state.groups[1].color);
  });
});

describe('stored', () => {
  const stored = new Map<string, string>();
  const storage: SurfaceStorage = {
    get: (name) => stored.get(name) ?? null,
    set: (name, value) => void stored.set(name, value),
    remove: (name) => void stored.delete(name),
    names: () => [...stored.keys()],
  };
  const isFile = (row: OpenTab): row is FileTab => !row.id.startsWith('diff:');
  const again = (state: Tabs<FileTab>) => {
    saveTabs(storage, 'tabs', state);
    return loadTabs(storage, 'tabs', isFile);
  };

  it('come back as they were, with what each shows', () => {
    const state = showTab(inGroup(opened('a', tab('b', { path: '/b.ts' }), preview('c')), 'X', ['b']), 'b');
    const back = again(state);
    expect(drawn(back)).toBe('a X(b) c ^b');
    expect(back.tabs).toEqual(state.tabs);
    expect(back.groups).toEqual(state.groups);
  });

  it('bring up what was up last where the one that is isn’t stored with them', () => {
    const state = showTab(showTab(opened('a', 'b', 'diff:c'), 'b'), 'diff:c');
    expect(drawn(again({ ...state, tabs: state.tabs.filter(isFile) }))).toBe('a b ^b');
  });

  it('leave out what is no tab or no group, and the second of two', () => {
    const text = JSON.stringify({
      tabs: [null, 'a', { name: 'none' }, { id: 'diff:x' }, { id: 'a', group: 'X' }, { id: 'b', group: 'Y' }, { id: 'a', path: '/second' }],
      groups: [
        { id: 'X', name: 'X', color: 'mauve' },
        { id: 'Y', name: 'Y', color: 'blue' },
        { id: 'Z', name: 'Z', color: 'blue' },
      ],
      active: 'gone',
    });
    stored.set('tabs', text);
    const back = loadTabs(storage, 'tabs', isFile);
    expect(drawn(back)).toBe('a Y(b) ^a');
    expect(back.groups.map(({ id }) => id)).toEqual(['Y']);
    expect(back.tabs[0].path).toBeUndefined();
  });

  it('are none where nothing was stored, or nothing that can be read', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const text of [undefined, '', 'null', '[]', '{"tabs":7}', '{"tabs"']) {
      if (text === undefined) stored.clear();
      else stored.set('tabs', text);
      expect(loadTabs(storage, 'tabs', isFile), String(text)).toEqual(noTabs());
    }
  });
});
