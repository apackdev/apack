// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { arrangeTabs, tabContext, useTabDragDrop, type DraggableTab, type DropGroup } from '../../src/composables/useTabDragDrop.ts';

const TAB_WIDTH = 100;

/**
 * A bar as its surface draws it: each row's groups first, each a label and, while it is open, its tabs, then the tabs on
 * their own. Every label and tab is 100px wide, so the nth of a row spans n*100 to n*100+100.
 */
function bar(tabs: DraggableTab[], groups: DropGroup[] = []) {
  const calls: unknown[][] = [];
  const say =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const rows = { pinned: document.createElement('div'), main: document.createElement('div') };
  const elements = new Map<string, HTMLElement>();

  for (const [container, row] of Object.entries(rows)) {
    const isPinned = container === 'pinned';
    row.dataset.container = container;
    row.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 30);
    const place = (id: string, className: string, data: Record<string, string>) => {
      const el = document.createElement('div');
      const x = row.children.length * TAB_WIDTH;
      el.className = className;
      Object.assign(el.dataset, data);
      el.getBoundingClientRect = () => new DOMRect(x, 0, TAB_WIDTH, 30);
      row.append(el);
      elements.set(id, el);
    };
    for (const group of groups.filter((g) => (g.isPinned ?? false) === isPinned)) {
      place(group.id, 'group-label', { groupId: group.id });
      if (group.isCollapsed) continue;
      for (const tab of tabs) if (tabContext(tab, groups) === group.id) place(tab.id, 'tab-item', { tabId: tab.id, groupId: group.id });
    }
    const context = isPinned ? 'pinned' : 'ungrouped';
    for (const tab of tabs) if (tabContext(tab, groups) === context) place(tab.id, 'tab-item', { tabId: tab.id, context });
    document.body.append(row);
  }

  const drag = useTabDragDrop({
    tabs: ref(tabs),
    tabGroups: ref(groups),
    pinnedContainer: ref(rows.pinned),
    mainContainer: ref(rows.main),
    onPinTab: say('pin'),
    onUnpinTab: say('unpin'),
    onPinTabAt: say('pinAt'),
    onUnpinTabAt: say('unpinAt'),
    onAddToGroup: say('add'),
    onAddToGroupAt: say('addAt'),
    onRemoveFromGroup: say('remove'),
    onReorder: say('reorder'),
    onExpandGroup: say('expand'),
  });

  const event = (target: Element, currentTarget: Element, clientX = 0, relatedTarget: Element | null = null) =>
    ({
      target,
      currentTarget,
      clientX,
      relatedTarget,
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { setData() {} },
    }) as unknown as DragEvent;

  return {
    drag,
    calls,
    start: (id: string) => {
      const el = elements.get(id)!;
      drag.handleDragStart(
        tabs.find((tab) => tab.id === id)!,
        event(el, el),
      );
    },
    over: (row: 'pinned' | 'main', x: number) => {
      drag.handleDragOver(event(rows[row], rows[row], x));
    },
    drop: (row: 'pinned' | 'main') => {
      drag.handleDrop(event(rows[row], rows[row]));
    },
    leaveFor: (to: Element | null) => {
      drag.handleDragLeave(event(rows.main, rows.main, 0, to));
    },
    overLabel: (groupId: string) => {
      const el = elements.get(groupId)!;
      drag.handleGroupDragOver(event(el, el), groupId);
    },
    dropOnLabel: (groupId: string) => {
      const el = elements.get(groupId)!;
      drag.handleGroupDrop(event(el, el), groupId);
    },
    leaveLabel: (groupId: string, to: Element | null) => {
      const el = elements.get(groupId)!;
      drag.handleGroupDragLeave(event(el, el, 0, to), groupId);
    },
  };
}

const tab = (id: string, rest: Partial<DraggableTab> = {}): DraggableTab => ({ id, ...rest });
const group = (id: string, rest: Partial<DropGroup> = {}): DropGroup => ({ id, color: 'green', isCollapsed: false, ...rest });

describe('the rows of a bar', () => {
  const rowsOf = (tabs: DraggableTab[], groups: (DropGroup & { order: number })[]) => {
    const { pinned, main } = arrangeTabs(tabs, groups, (each) => each);
    const plain = (row: typeof main) => [row.groups.map((g) => [g.group.id, g.tabs.map((t) => t.id)]), row.tabs.map((t) => t.id)];
    return { pinned: plain(pinned), main: plain(main) };
  };

  it("draw each row's groups in order, an empty one included, and then the tabs on their own", () => {
    expect(
      rowsOf(
        [
          tab('a'),
          tab('g2', { groupId: 'g' }),
          tab('p', { pinned: true }),
          tab('g1', { groupId: 'g' }),
          tab('h1', { groupId: 'h', pinned: true }),
        ],
        [
          { ...group('empty'), order: 2 },
          { ...group('h', { isPinned: true }), order: 1 },
          { ...group('g'), order: 0 },
        ],
      ),
    ).toEqual({
      pinned: [[['h', ['h1']]], ['p']],
      main: [
        [
          ['g', ['g2', 'g1']],
          ['empty', []],
        ],
        ['a'],
      ],
    });
  });

  it('draw every tab once, whatever its group and its pin say', () => {
    const groups = [
      { ...group('g'), order: 0 },
      { ...group('h', { isPinned: true }), order: 1 },
    ];
    const tabs = [undefined, 'g', 'h', 'gone'].flatMap((groupId) =>
      [true, false].map((pinned) => tab(`${groupId}-${pinned}`, { groupId, pinned })),
    );
    const drawn = Object.values(rowsOf(tabs, groups)).flat(Infinity);
    for (const { id } of tabs)
      expect(
        drawn.filter((each) => each === id),
        id,
      ).toHaveLength(1);
  });
});

/** Picks `id` up, holds it at `x` of `row` and lets go */
function carry(b: ReturnType<typeof bar>, id: string, row: 'pinned' | 'main', x: number) {
  b.start(id);
  b.over(row, x);
  b.drop(row);
  return b.calls;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('where a tab shows', () => {
  it("is its group, while the group is there and in the tab's row", () => {
    expect(tabContext(tab('a', { groupId: 'g' }), [group('g')])).toBe('g');
    expect(tabContext(tab('a', { groupId: 'g', pinned: true }), [group('g', { isPinned: true })])).toBe('g');
  });

  it('is on its own when the group is gone or in the other row', () => {
    expect(tabContext(tab('a', { groupId: 'g' }), [])).toBe('ungrouped');
    expect(tabContext(tab('a', { groupId: 'g', pinned: true }), [group('g')])).toBe('pinned');
  });
});

describe('reordering', () => {
  const three = () => bar([tab('a'), tab('b'), tab('c')]);

  it.each([
    ['a', 280, [['reorder', 0, 2]]],
    ['a', 220, [['reorder', 0, 1]]],
    ['c', 20, [['reorder', 2, 0]]],
    ['c', 80, [['reorder', 2, 1]]],
  ])('moves %s to where it was let go at %i', (id, x, calls) => {
    expect(carry(three(), id, 'main', x)).toEqual(calls);
  });

  it('takes the ends of the row from beyond the first and the last tab', () => {
    expect(carry(three(), 'b', 'main', 900)).toEqual([['reorder', 1, 2]]);
    expect(carry(three(), 'b', 'main', -50)).toEqual([['reorder', 1, 0]]);
  });

  it('leaves a tab let go over its own place where it was', () => {
    expect(carry(three(), 'b', 'main', 150)).toEqual([]);
  });

  it('leaves the only tab of a row where it was', () => {
    expect(carry(bar([tab('a')]), 'a', 'main', 500)).toEqual([]);
  });
});

describe('moving between rows and groups', () => {
  it('pins and unpins beside the tab it was let go at', () => {
    const tabs = [tab('p', { pinned: true }), tab('a'), tab('b')];
    expect(carry(bar(tabs), 'a', 'pinned', 80)).toEqual([['pinAt', 'a', 'p', 'right']]);
    expect(carry(bar(tabs), 'p', 'main', 120)).toEqual([['unpinAt', 'p', 'b', 'left']]);
  });

  it('unpins into a main row holding nothing', () => {
    expect(carry(bar([tab('p', { pinned: true })]), 'p', 'main', 300)).toEqual([['unpin', 'p']]);
  });

  it('joins a group at the place it was let go, leaving the row or group it was in', () => {
    const tabs = [tab('p', { pinned: true }), tab('g1', { groupId: 'g' }), tab('h1', { groupId: 'h' }), tab('a')];
    const groups = [group('g'), group('h')];
    // The main row: g's label, g1, h's label, h1, a
    expect(carry(bar(tabs, groups), 'a', 'main', 120)).toEqual([['addAt', 'a', 'g', 'g1', 'left']]);
    expect(carry(bar(tabs, groups), 'h1', 'main', 180)).toEqual([
      ['remove', 'h1'],
      ['addAt', 'h1', 'g', 'g1', 'right'],
    ]);
    expect(carry(bar(tabs, groups), 'p', 'main', 120)).toEqual([
      ['unpin', 'p'],
      ['addAt', 'p', 'g', 'g1', 'left'],
    ]);
  });

  it('joins a group on its label, a pinned tab unpinned first', () => {
    const b = bar([tab('p', { pinned: true }), tab('g1', { groupId: 'g' })], [group('g')]);
    b.start('p');
    b.overLabel('g');
    b.dropOnLabel('g');
    expect(b.calls).toEqual([
      ['unpin', 'p'],
      ['add', 'p', 'g'],
    ]);
  });

  it('keeps a tab pinned that joins a pinned group, and pins one that was not', () => {
    const tabs = [tab('p', { pinned: true }), tab('g1', { groupId: 'g', pinned: true }), tab('a')];
    const joined = (id: string) => {
      const b = bar(tabs, [group('g', { isPinned: true })]);
      b.start(id);
      b.overLabel('g');
      b.dropOnLabel('g');
      return b.calls;
    };
    expect(joined('p')).toEqual([['add', 'p', 'g']]);
    expect(joined('a')).toEqual([
      ['pin', 'a'],
      ['add', 'a', 'g'],
    ]);
    // The pinned row: g's label, g1, p
    expect(carry(bar(tabs, [group('g', { isPinned: true })]), 'p', 'pinned', 120)).toEqual([['addAt', 'p', 'g', 'g1', 'left']]);
  });

  it('changes nothing on the label of the group it is in', () => {
    const b = bar([tab('g1', { groupId: 'g' })], [group('g')]);
    b.start('g1');
    b.dropOnLabel('g');
    expect(b.calls).toEqual([]);
  });

  it('leaves the choice to the labels in a row of collapsed groups', () => {
    const b = bar([tab('g1', { groupId: 'g' }), tab('p', { pinned: true })], [group('g', { isCollapsed: true })]);
    expect(carry(b, 'p', 'main', 500)).toEqual([]);
  });

  it('opens a collapsed group a tab is held over', () => {
    const b = bar([tab('g1', { groupId: 'g' }), tab('a')], [group('g', { isCollapsed: true })]);
    b.start('a');
    b.overLabel('g');
    expect(b.calls).toEqual([['expand', 'g']]);
  });
});

describe('what is drawn while dragging', () => {
  it('puts the indicator at the edge the tab would land on, in the colour of the group it would join', () => {
    const b = bar([tab('g1', { groupId: 'g' }), tab('a'), tab('b')], [group('g')]);
    expect(b.drag.getDropIndicatorStyle()).toEqual({});
    b.start('b');
    b.over('main', 120);
    expect(b.drag.getDropIndicatorStyle()).toEqual({ left: '100px', backgroundColor: 'var(--color-green)' });
    b.over('main', 280);
    expect(b.drag.getDropIndicatorStyle()).toEqual({ left: '300px', backgroundColor: 'rgb(59, 130, 246)' });
  });

  it('marks the group held over until the tab leaves its label', () => {
    const b = bar([tab('g1', { groupId: 'g' }), tab('a')], [group('g')]);
    b.start('a');
    b.overLabel('g');
    expect(b.drag.dragOverGroupId.value).toBe('g');
    b.leaveLabel('g', document.querySelector('.group-label'));
    expect(b.drag.dragOverGroupId.value).toBe('g');
    b.leaveLabel('g', document.querySelector('.tab-item'));
    expect(b.drag.dragOverGroupId.value).toBeNull();
  });

  it('ends when the tab leaves both rows, and not on the way from one to the other', () => {
    const b = bar([tab('p', { pinned: true }), tab('a')]);
    b.start('a');
    b.leaveFor(document.querySelector('[data-container="pinned"]'));
    expect(b.drag.draggedTab.value?.id).toBe('a');
    b.leaveFor(document.body);
    expect(b.drag.draggedTab.value).toBeUndefined();
  });

  it('does nothing with something dragged that is no tab of the bar', () => {
    const b = bar([tab('a')]);
    b.over('main', 50);
    b.drop('main');
    expect(b.calls).toEqual([]);
  });
});
