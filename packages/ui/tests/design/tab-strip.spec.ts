// @vitest-environment jsdom
// A strip of tabs from the keyboard and with the mouse, its groups, and what the menus of both offer
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { byRole, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import TabStrip, { moveTab, type StripGroup, type StripTab, type TabMove } from '../../src/design/TabStrip.vue';

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const tab = (id: string, more: Partial<StripTab> = {}): StripTab => ({ id, name: `${id}.ts`, ...more });
const group = (id: string, more: Partial<StripGroup> = {}): StripGroup => ({ id, name: id, color: 'blue', ...more });

const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const drawn = () => tabs().map((element) => element.dataset.tab);
const tabOf = (id: string) => tabs().find((element) => element.dataset.tab === id)!;
const labelOf = (id: string) => document.querySelector<HTMLElement>(`[data-group="${id}"]`)!;
const said = () => document.querySelector('[data-announcements]')?.textContent?.trim();
/** What the keys are on: a tab's id, or a group's name with a # */
const focused = () => {
  const element = document.activeElement as HTMLElement;
  const owner = element.closest<HTMLElement>('[data-group]')?.dataset.group;
  return owner ? `#${owner}` : element.dataset.tab;
};

type Props = Record<string, unknown> & { tabs: StripTab[]; groups?: StripGroup[]; active?: string };

/** A strip whose owner does as it asks: selects, closes, moves, renames and changes groups */
async function openStrip(given: Partial<Props> = {}) {
  const events = vi.fn<(name: string, ...given: unknown[]) => void>();
  const changes = {
    onSelect: (id: string) => {
      events('select', id);
      props.active = id;
    },
    onClose: (ids: string[]) => {
      events('close', ids);
      props.tabs = props.tabs.filter((one) => !ids.includes(one.id));
    },
    onMove: (move: TabMove) => {
      events('move', move);
      props.tabs = moveTab(props.tabs, move);
    },
    onRename: (id: string, name: string) => {
      events('rename', id, name);
      props.tabs = props.tabs.map((one) => (one.id === id ? { ...one, name } : one));
    },
    onKeep: (id: string) => events('keep', id),
    onNewGroup: (id: string) => {
      events('new-group', id);
      props.groups = [...(props.groups ?? []), group('New')];
      props.tabs = props.tabs.map((one) => (one.id === id ? { ...one, group: 'New' } : one));
    },
    onChangeGroup: (id: string, change: Partial<StripGroup>) => {
      events('change-group', id, change);
      props.groups = props.groups?.map((one) => (one.id === id ? { ...one, ...change } : one));
    },
    onUngroup: (id: string) => events('ungroup', id),
    onAdd: () => events('add'),
  };
  const { props } = await mountHeld<Props>(
    TabStrip,
    { label: 'Open files', active: 'a', tabs: [tab('a'), tab('b'), tab('c')], ...changes, ...given },
    [],
  );
  return { props, events, calls: () => events.mock.calls };
}

const focusActive = () => document.querySelector<HTMLElement>('[role="tab"][tabindex="0"], [data-group] [tabindex="0"]')!.focus();
const item = (name: string) => byRole('menuitem', name);

async function menuOf(element: Element) {
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  return [...document.querySelectorAll('[role^="menuitem"]')].map((one) => one.textContent!.trim());
}
async function choose(name: string) {
  item(name).click();
  await settle();
}
async function openSub(name: string) {
  item(name).focus();
  await press('ArrowRight');
  await settle();
}

it('has the active tab in view: as the strip appears, and when another is selected', async () => {
  const brought: (string | undefined)[] = [];
  // Nothing is laid out here, so what is asked for counts
  Element.prototype.scrollIntoView = function (this: HTMLElement) {
    brought.push(this.dataset.tab);
  };
  const { props } = await openStrip({ active: 'c' });
  expect(brought).toEqual(['c']);
  props.active = 'a';
  await settle();
  expect(brought).toEqual(['c', 'a']);
});

describe('from the keyboard', () => {
  it('is one stop for Tab, and the arrows go along it without showing what they pass', async () => {
    const { events } = await openStrip({ active: 'b' });
    expect(tabs().map((element) => element.tabIndex)).toEqual([-1, 0, -1]);
    focusActive();
    await press('ArrowRight');
    expect(focused()).toBe('c');
    expect(tabs().map((element) => element.tabIndex)).toEqual([-1, -1, 0]);
    await press('Home');
    expect(focused()).toBe('a');
    expect(events).not.toHaveBeenCalled();
    await press('Enter');
    expect(events).toHaveBeenCalledExactlyOnceWith('select', 'a');
    expect(tabOf('a').getAttribute('aria-selected')).toBe('true');
  });

  it('closes a tab with Delete, and goes on to the one beside it', async () => {
    const { calls } = await openStrip({ active: 'b' });
    focusActive();
    await press('Delete');
    await settle();
    expect(drawn()).toEqual(['a', 'c']);
    expect(focused()).toBe('c');
    // A key held down closes the one it was pressed on alone
    await press('Delete', { repeat: true });
    await press('Delete');
    await settle();
    expect(focused()).toBe('a');
    expect(calls()).toEqual([
      ['close', ['b']],
      ['close', ['c']],
    ]);
  });

  it('goes on to the one beside it from a tab that was closed from its menu', async () => {
    await openStrip({ active: 'b' });
    focusActive();
    await menuOf(tabOf('b'));
    await choose('Close');
    expect(drawn()).toEqual(['a', 'c']);
    expect(focused()).toBe('c');
  });

  it('goes on to the nearest that stays, as its owner takes tabs away', async () => {
    const { props } = await openStrip({ tabs: ['a', 'b', 'c', 'd', 'e'].map((id) => tab(id)), active: 'c' });
    focusActive();
    props.tabs = [tab('a'), tab('b'), tab('e')];
    await settle();
    expect(focused()).toBe('e');
    props.tabs = [tab('a')];
    await settle();
    expect(focused()).toBe('a');
    props.tabs = [];
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves the focus with what took it as the tab went', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    const { props } = await openStrip();
    focusActive();
    props.tabs = [tab('b'), tab('c')];
    // As what the next tab holds does once it is drawn
    void nextTick(() => field.focus());
    await settle();
    expect(document.activeElement).toBe(field);
  });

  it('takes no focus for the tab beside one that the pointer closed, whose button has it', async () => {
    const { props } = await openStrip();
    const close = tabOf('a').querySelector('button')!;
    close.focus();
    props.tabs = [tab('b'), tab('c')];
    await settle();
    expect(close.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it('stays on a tab that is not closed after all', async () => {
    const asked = vi.fn();
    const { props } = await openStrip({ onClose: asked });
    focusActive();
    await press('Delete');
    await settle();
    expect(asked).toHaveBeenCalledOnce();
    expect(focused()).toBe('a');
    // It is closed later by something else, while the focus is elsewhere
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    props.tabs = [tab('b'), tab('c')];
    await settle();
    expect(document.activeElement).toBe(field);
  });

  it('moves a tab with Alt and the arrows, through a group, and says where it is', async () => {
    await openStrip({ movable: true, groups: [group('Lib')], tabs: [tab('a'), tab('b', { group: 'Lib' }), tab('c')] });
    focusActive();
    expect(tabOf('a').getAttribute('aria-keyshortcuts')).toBe('Delete Alt+ArrowLeft Alt+ArrowRight');
    await press('ArrowRight', { altKey: true });
    await settle();
    expect([said(), focused()]).toEqual(['a.ts, 1 of 2 in Lib', 'a']);
    await press('ArrowRight', { altKey: true });
    await settle();
    await press('ArrowRight', { altKey: true });
    await settle();
    expect(said()).toBe('a.ts, 2 of 3');
    expect(drawn()).toEqual(['b', 'a', 'c']);
    await press('ArrowRight', { altKey: true });
    await settle();
    await press('ArrowRight', { altKey: true });
    expect(said()).toBe('a.ts, 3 of 3');
    expect(focused()).toBe('a');
  });

  it('leaves Alt and the arrows alone when its tabs stay in their order', async () => {
    const { events } = await openStrip();
    focusActive();
    expect(await press('ArrowRight', { altKey: true })).toBe(true);
    expect(events).not.toHaveBeenCalled();
  });

  it('renames where a tab can be renamed', async () => {
    const { calls } = await openStrip({ renamable: ({ id }: StripTab) => id !== 'b', active: 'b' });
    focusActive();
    expect(await press('F2')).toBe(true);
    await press('ArrowRight');
    await press('F2');
    const field = document.activeElement as HTMLInputElement;
    expect(field.getAttribute('aria-label')).toBe('Tab name');
    // The letters are the name's, and close no tab
    await press('Backspace');
    field.value = 'main.ts';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Enter');
    await settle();
    expect(calls()).toEqual([['rename', 'c', 'main.ts']]);
    expect(focused()).toBe('c');
  });
});

describe('with the mouse', () => {
  it('shows a tab, closes it with its cross and with the middle button, and keeps a preview pressed twice', async () => {
    const { calls } = await openStrip({ tabs: [tab('a'), tab('b', { isPreview: true }), tab('c'), tab('p', { isPinned: true })] });
    tabOf('b').click();
    tabOf('b').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    tabOf('b').querySelector('button')!.click();
    tabOf('c').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    // A pinned tab is unpinned first
    tabOf('p').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(calls()).toEqual([
      ['select', 'b'],
      ['keep', 'b'],
      ['close', ['b']],
      ['close', ['c']],
    ]);
  });

  it('says of a tab what its marks show', async () => {
    await openStrip({ tabs: [tab('a', { isUnsaved: true }), tab('b', { isBusy: true }), tab('c', { isPinned: true })] });
    expect(['a', 'b', 'c'].map((id) => tabOf(id).getAttribute('aria-label'))).toEqual(['a.ts, not saved', 'b.ts, working', 'c.ts, pinned']);
  });

  it('has a button that adds one when it is given its name, which says the keys that do so too', async () => {
    const { calls, props } = await openStrip({ addLabel: 'New tab', addShortcut: 'ctrl+alt+t', tabs: [] });
    const keys = () => byRole('button', 'New tab').getAttribute('aria-keyshortcuts');
    expect(keys()).toBe('Alt+Control+T');
    byRole('button', 'New tab').click();
    expect(calls()).toEqual([['add']]);
    // It is drawn after the last tab where there are any
    props.tabs = [tab('a')];
    await nextTick();
    expect(keys()).toBe('Alt+Control+T');
  });
});

describe('groups', () => {
  const grouped = () => ({
    groups: [group('Lib'), group('Empty')],
    tabs: [tab('a'), tab('b', { group: 'Lib' }), tab('c', { group: 'Lib' }), tab('d')],
  });

  it('fold away their tabs, which the keys then pass by', async () => {
    const { calls } = await openStrip(grouped());
    const label = byRole('button', 'Lib, 2 tabs');
    expect(document.querySelector('[data-group="Empty"]')).toBeNull();
    expect(document.querySelector('[role="tablist"][aria-label="Lib"]')!.children).toHaveLength(2);
    focusActive();
    await press('ArrowRight');
    expect(focused()).toBe('#Lib');
    await press('Enter');
    expect(calls()).toEqual([['change-group', 'Lib', { isCollapsed: true }]]);
    expect(label.getAttribute('aria-expanded')).toBe('false');
    expect(drawn()).toEqual(['a', 'd']);
    await press('ArrowRight');
    expect(focused()).toBe('d');
  });

  it('are renamed, recoloured, taken apart and closed from their menu', async () => {
    const { calls } = await openStrip({ ...grouped(), pinnable: true });
    expect(await menuOf(labelOf('Lib'))).toEqual(['Pin group', 'Color', 'Ungroup', 'Close group']);
    const field = byRole('textbox', 'Group name') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    field.value = 'Library';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Enter');
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();

    await menuOf(labelOf('Lib'));
    await openSub('Color');
    expect(byRole('menuitemcheckbox', 'Blue').getAttribute('aria-checked')).toBe('true');
    byRole('menuitemcheckbox', 'Green').click();
    await settle();
    await menuOf(labelOf('Lib'));
    await choose('Ungroup');
    await menuOf(labelOf('Lib'));
    await choose('Pin group');
    await menuOf(labelOf('Lib'));
    await choose('Close group');
    expect(calls()).toEqual([
      ['change-group', 'Lib', { name: 'Library' }],
      ['change-group', 'Lib', { color: 'green' }],
      ['ungroup', 'Lib'],
      ['change-group', 'Lib', { isPinned: true }],
      ['close', ['b', 'c']],
    ]);
  });

  it('have a menu that opens on the name, from which the arrows and Tab go on to the rest', async () => {
    const { calls } = await openStrip(grouped());
    await menuOf(labelOf('Lib'));
    const field = byRole('textbox', 'Group name');
    expect(document.activeElement).toBe(field);
    for (const [key, shiftKey, row] of [
      ['ArrowDown', false, 'Color'],
      ['ArrowDown', true, 'Color'],
      ['Tab', false, 'Color'],
      ['ArrowUp', false, 'Close group'],
      ['ArrowUp', true, 'Close group'],
      ['Tab', true, 'Close group'],
    ] as const) {
      field.focus();
      await press(key, { shiftKey });
      expect(document.activeElement).toBe(item(row));
    }
    await press('ArrowDown');
    expect(document.activeElement).toBe(field);
    expect(calls()).toEqual([]);
  });

  it('are made from the menu of a tab, and named at once', async () => {
    const { calls } = await openStrip({ groups: [] });
    await menuOf(tabOf('b'));
    await openSub('Add to group');
    await choose('New group');
    expect(calls()).toEqual([['new-group', 'b']]);
    expect(document.activeElement).toBe(byRole('textbox', 'Group name'));
    expect((document.activeElement as HTMLInputElement).value).toBe('New');
  });

  it('take a tab in and let it out from its menu', async () => {
    const { props } = await openStrip({ ...grouped() });
    await menuOf(tabOf('d'));
    await openSub('Add to group');
    byRole('menuitemcheckbox', 'Lib').click();
    await settle();
    expect(props.tabs.find(({ id }) => id === 'd')!.group).toBe('Lib');
    await menuOf(tabOf('b'));
    await choose('Remove from group');
    expect(props.tabs.map(({ id, group: of }) => (of ? `${id}@${of}` : id))).toEqual(['a', 'c@Lib', 'd@Lib', 'b']);
  });
});

describe('the menu of a tab', () => {
  it('offers what the strip can do with it, and what else it is given', async () => {
    const more = vi.fn(() => [{ label: 'Copy path' }]);
    const { calls } = await openStrip({
      menu: more,
      renamable: true,
      pinnable: true,
      tabs: [tab('a', { isPreview: true }), tab('b'), tab('p', { isPinned: true })],
    });
    expect(await menuOf(tabOf('a'))).toEqual(['Keep open', 'Rename', 'Pin', 'Copy path', 'Close', 'Close others']);
    // What is pinned stays
    await choose('Close others');
    expect(calls()).toEqual([['close', ['b']]]);
    expect(await menuOf(tabOf('p'))).toEqual(['Rename', 'Unpin', 'Copy path', 'Close', 'Close others']);
  });

  it('says which keys close the tab that is shown, and no other', async () => {
    await openStrip({ closeShortcut: 'ctrl+alt+w' });
    const keyed = async (id: string) => {
      await menuOf(tabOf(id));
      const rows = [...document.querySelectorAll('[role="menuitem"][aria-keyshortcuts]')];
      return rows.map((row) => row.getAttribute('aria-keyshortcuts'));
    };
    expect(await keyed('b')).toEqual([]);
    expect(await keyed('a')).toEqual(['Alt+Control+W']);
  });

  it('pins to the end of the pinned row, and back to the end of the other', async () => {
    const { props } = await openStrip({ pinnable: true, tabs: [tab('p', { isPinned: true }), tab('a'), tab('b')] });
    await menuOf(tabOf('a'));
    await choose('Pin');
    expect(drawn()).toEqual(['p', 'a', 'b']);
    await menuOf(tabOf('p'));
    await choose('Unpin');
    expect(drawn()).toEqual(['a', 'b', 'p']);
    expect(props.tabs.filter(({ isPinned }) => isPinned).map(({ id }) => id)).toEqual(['a']);
  });
});

describe('dragging', () => {
  const WIDTH = 100;
  function lay() {
    [...document.querySelectorAll<HTMLElement>('[data-tab], [data-group]')].forEach((element, index) => {
      element.getBoundingClientRect = () => new DOMRect(index * WIDTH, 0, WIDTH, 32);
    });
  }
  const at = (element: Element, part: number) => element.getBoundingClientRect().left + part * WIDTH;
  const transfer = () => ({ types: [], effectAllowed: '', dropEffect: '' }) as unknown as DataTransfer;
  function drag(type: string, element: Element, dataTransfer: DataTransfer, clientX = 0) {
    element.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }), { dataTransfer }));
    return nextTick();
  }
  async function dragTo(from: Element, over: Element, part: number) {
    lay();
    const data = transfer();
    await drag('dragstart', from, data);
    await drag('dragover', over, data, at(over, part));
    const { dropEffect } = data;
    await drag('drop', over, data, at(over, part));
    await drag('dragend', from, data);
    return dropEffect;
  }

  it('puts a tab where it is dropped, and a group with its tabs', async () => {
    await openStrip({
      movable: true,
      groups: [group('Lib')],
      tabs: [tab('a'), tab('b', { group: 'Lib' }), tab('c', { group: 'Lib' }), tab('d')],
    });
    expect(await dragTo(tabOf('d'), tabOf('a'), 0.2)).toBe('move');
    expect(drawn()).toEqual(['d', 'a', 'b', 'c']);
    await dragTo(labelOf('Lib'), tabOf('d'), 0.2);
    expect(drawn()).toEqual(['b', 'c', 'd', 'a']);
    expect(await dragTo(labelOf('Lib'), tabOf('c'), 0.8)).toBe('none');
    await dragTo(tabOf('a'), labelOf('Lib'), 0.8);
    expect(drawn()).toEqual(['a', 'b', 'c', 'd']);
    expect(document.querySelector('[role="tablist"][aria-label="Lib"]')!.children).toHaveLength(3);
  });

  it('opens a folded group a tab is held over, to be put where it belongs there', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await openStrip({
      movable: true,
      groups: [group('Lib', { isCollapsed: true }), group('Docs', { isCollapsed: true })],
      tabs: [tab('a'), tab('b', { group: 'Lib' }), tab('c', { group: 'Lib' }), tab('d', { group: 'Docs' })],
    });
    lay();
    const data = transfer();
    await drag('dragstart', tabOf('a'), data);
    await drag('dragover', labelOf('Docs'), data, at(labelOf('Docs'), 0.8));
    vi.advanceTimersByTime(500);
    await drag('dragover', labelOf('Lib'), data, at(labelOf('Lib'), 0.8));
    vi.advanceTimersByTime(500);
    await nextTick();
    expect(drawn(), 'neither for as long as it takes').toEqual(['a']);
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(drawn()).toEqual(['a', 'b', 'c']);
  });

  it('leaves what is dragged in from elsewhere to others', async () => {
    const { events } = await openStrip({ movable: true });
    const data = transfer();
    lay();
    await drag('dragover', tabOf('a'), data, 10);
    await drag('drop', tabOf('a'), data, 10);
    expect(data.dropEffect).toBe('');
    expect(events).not.toHaveBeenCalled();
  });
});
