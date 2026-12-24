// The open tabs of a strip, for whoever holds them: their order and groups, which one is up, what comes up when that one
// goes, and those that can be opened again. They are plain data, and each function answers what they are after a change: a
// machine keeps them in its data, and `TabStrip` draws `tabs`, `groups` and `active` and has an event for each change.
import { ALL_COLORS, getNextAvailableColor, type SurfaceStorage } from '@apackdev/sdk/fe';
import { gathered, moveTab, tabRows, type StripGroup, type TabMove } from './design/internal/tab-rows.ts';

/** What is known here of a tab. The rest of it, its name and what it shows, is its holder's */
export interface OpenTab {
  id: string;
  /** The id of the group it is in */
  group?: string;
  /** It is in the pinned row, as its group is where it is in one */
  isPinned?: boolean;
  /** It goes when the next preview is opened, unless it is kept */
  isPreview?: boolean;
}

export interface Tabs<T extends OpenTab> {
  tabs: readonly T[];
  groups: readonly StripGroup[];
  /** The id of the tab that is up, where one is */
  active: string | undefined;
  /** The ids of the tabs that were up, the last one first */
  seen: readonly string[];
  /** What a person closed, the last one first, each with its place and its group as they were */
  closed: readonly { tab: T; at: number; group?: StripGroup }[];
}

/** How many tabs are remembered as seen, and how many as closed */
const MAX_SEEN = 100;
const MAX_CLOSED = 25;

export const noTabs = <T extends OpenTab>(): Tabs<T> => ({ tabs: [], groups: [], active: undefined, seen: [], closed: [] });

const has = (rows: readonly { id: string }[], id: string | undefined): boolean => rows.some((row) => row.id === id);

/** The tabs of a group stand together, as they are drawn, and a group goes with the last of them */
function arranged<T extends OpenTab>(state: Tabs<T>): Tabs<T> {
  const groups = state.groups.filter((group) => state.tabs.some((tab) => tab.group === group.id));
  return { ...state, tabs: gathered(state.tabs), groups };
}

/** Brings a tab up. With none given no tab is, and what is shown then is no tab's */
export function showTab<T extends OpenTab>(state: Tabs<T>, id: string | undefined): Tabs<T> {
  if (id === undefined) return { ...state, active: undefined };
  if (!has(state.tabs, id)) return state;
  return { ...state, active: id, seen: [id, ...state.seen.filter((other) => other !== id)].slice(0, MAX_SEEN) };
}

/**
 * Opens a tab at the end and brings it up. The preview there is goes when another is opened. A tab that is open already
 * stays where it is, takes what is given of it, and is a preview no longer once it was opened to stay.
 */
export function openTab<T extends OpenTab>(state: Tabs<T>, tab: T): Tabs<T> {
  const closed = state.closed.filter((other) => other.tab.id !== tab.id);
  if (!has(state.tabs, tab.id)) {
    const tabs = [...state.tabs.filter((other) => !(tab.isPreview && other.isPreview)), tab];
    return showTab(arranged({ ...state, tabs, closed }), tab.id);
  }
  const tabs = state.tabs.map((there) => {
    if (there.id !== tab.id) return there;
    const { group, isPinned } = there;
    return { ...there, ...tab, group, isPinned, isPreview: there.isPreview && tab.isPreview };
  });
  return showTab({ ...state, tabs, closed }, tab.id);
}

/** What may be changed of a tab, which is of one kind where a strip holds several */
export type TabChange<T extends OpenTab> = T extends unknown ? Partial<Omit<T, 'id'>> : never;

/** Changes what is known of a tab, also of one that is closed, which is opened again as it is by then */
export function changeTab<T extends OpenTab>(state: Tabs<T>, id: string, change: TabChange<T>): Tabs<T> {
  const changed = (tab: T): T => (tab.id === id ? { ...tab, ...change } : tab);
  return { ...state, tabs: state.tabs.map(changed), closed: state.closed.map((row) => ({ ...row, tab: changed(row.tab) })) };
}

/** A preview stays, as one does that is pinned or put in a group */
export function keepTab<T extends OpenTab>(state: Tabs<T>, id: string): Tabs<T> {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, isPreview: false } : tab)) };
}

/** The ids of the tabs after the one that is up, then of those before it, the nearest first, as they are drawn */
function besideActive({ tabs, groups, active }: Tabs<OpenTab>): string[] {
  const rows = tabRows(
    tabs.map((tab) => ({ ...tab, name: '' })),
    groups,
  );
  const drawn = rows.flatMap((row) => row.runs.flatMap((run) => run.tabs.map((tab) => tab.id)));
  const at = drawn.indexOf(active ?? '');
  return at === -1 ? drawn : [...drawn.slice(at + 1), ...drawn.slice(0, at).reverse()];
}

function without<T extends OpenTab>(state: Tabs<T>, ids: readonly string[], then: 'seen' | 'beside'): Tabs<T> {
  const tabs = state.tabs.filter((tab) => !ids.includes(tab.id));
  const seen = state.seen.filter((id) => !ids.includes(id));
  const left = arranged({ ...state, tabs, seen });
  if (state.active === undefined || has(tabs, state.active)) return left;
  const next = (then === 'seen' ? seen : besideActive(state)).find((id) => has(tabs, id));
  return showTab({ ...left, active: undefined }, next ?? tabs[0]?.id);
}

/**
 * A person closes these, and can open them again. Where the one that was up is among them, the tab they were on before
 * comes up, or with `beside` the one after it and else the one before
 */
export function closeTabs<T extends OpenTab>(state: Tabs<T>, ids: readonly string[], then: 'seen' | 'beside' = 'seen'): Tabs<T> {
  let { tabs, closed } = state;
  for (const id of ids) {
    const at = tabs.findIndex((tab) => tab.id === id);
    if (at === -1) continue;
    const tab = tabs[at];
    closed = [{ tab, at, group: state.groups.find((group) => group.id === tab.group) }, ...closed];
    tabs = tabs.toSpliced(at, 1);
  }
  return { ...without(state, ids, then), closed: closed.slice(0, MAX_CLOSED) };
}

/**
 * What these showed is gone, and they go with it for good. Where the one that was up is among them, the one after it
 * comes up and else the one before, or with `seen` the tab a person was on before
 */
export function dropTabs<T extends OpenTab>(state: Tabs<T>, ids: readonly string[], then: 'seen' | 'beside' = 'beside'): Tabs<T> {
  return { ...without(state, ids, then), closed: state.closed.filter(({ tab }) => !ids.includes(tab.id)) };
}

/** Opens what was closed last where it was, to stay, in its group as that is by now, which is made again where it went */
export function reopenTab<T extends OpenTab>(state: Tabs<T>): Tabs<T> {
  const [last, ...closed] = state.closed;
  if (!last) return state;
  const there = state.groups.find((group) => group.id === last.tab.group);
  const group = there ?? last.group;
  const tab = { ...last.tab, isPreview: false, ...(group && { isPinned: group.isPinned === true }) };
  const groups = group && !there ? [...state.groups, group] : state.groups;
  return showTab(arranged({ ...state, tabs: state.tabs.toSpliced(last.at, 0, tab), closed, groups }), tab.id);
}

/** Moves a tab, or a group with its tabs, as the strip says */
export function moveTabs<T extends OpenTab>(state: Tabs<T>, move: TabMove): Tabs<T> {
  const moved = { ...state, tabs: moveTab(state.tabs, move) };
  if (move.isGroup) return changeGroup(moved, move.id, { isPinned: move.isPinned });
  const isKept = move.isPinned || move.group !== undefined;
  return arranged(isKept ? keepTab(moved, move.id) : moved);
}

/** What a group is called until it is given a name: by the first number that no other is */
export function nextGroupName(groups: readonly Pick<StripGroup, 'name'>[]): string {
  const isTaken = (name: string) => groups.some((group) => group.name === name);
  let number = 1;
  while (isTaken(`Group ${number}`)) number++;
  return `Group ${number}`;
}

/** Makes a group of a tab, where the tab is */
export function groupTab<T extends OpenTab>(state: Tabs<T>, id: string, { id: group, name }: Pick<StripGroup, 'id' | 'name'>): Tabs<T> {
  const isPinned = state.tabs.find((tab) => tab.id === id)?.isPinned === true;
  const groups = [...state.groups, { id: group, name, isPinned, color: getNextAvailableColor(state.groups, isPinned) }];
  const tabs = state.tabs.map((tab) => (tab.id === id ? { ...tab, group, isPreview: false } : tab));
  return arranged({ ...state, tabs, groups });
}

/** Renames, colours, folds or pins a group. Its tabs are pinned as it is */
export function changeGroup<T extends OpenTab>(state: Tabs<T>, id: string, change: Partial<Omit<StripGroup, 'id'>>): Tabs<T> {
  const { isPinned } = change;
  return {
    ...state,
    groups: state.groups.map((group) => (group.id === id ? { ...group, ...change } : group)),
    tabs: isPinned === undefined ? state.tabs : state.tabs.map((tab) => (tab.group === id ? { ...tab, isPinned } : tab)),
  };
}

/** Takes a group away. Its tabs stay, in no group */
export function ungroupTabs<T extends OpenTab>(state: Tabs<T>, id: string): Tabs<T> {
  return arranged({ ...state, tabs: state.tabs.map((tab) => (tab.group === id ? { ...tab, group: undefined } : tab)) });
}

/** Stores the tabs, their groups and which one is up, or was last where that one isn't among them */
export function saveTabs(storage: SurfaceStorage, name: string, { tabs, groups, active, seen }: Tabs<OpenTab>): void {
  const up = [active, ...seen].find((id) => has(tabs, id));
  try {
    storage.set(name, JSON.stringify({ tabs, groups, active: up }));
  } catch (error) {
    console.error('Failed to store the open tabs:', error);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isOpenTab = (value: unknown): value is OpenTab => isRecord(value) && typeof value.id === 'string';

const isGroup = (value: unknown): value is StripGroup =>
  isRecord(value)
  && typeof value.id === 'string'
  && typeof value.name === 'string'
  && (ALL_COLORS as readonly unknown[]).includes(value.color);

const rowsOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const firstOfEach = <T extends { id: string }>(rows: readonly T[]): T[] =>
  rows.filter((row, index) => rows.findIndex((other) => other.id === row.id) === index);

/** The tabs as they were stored, but for a row that is none, which `isTab` says of what its holder stores with it */
export function loadTabs<T extends OpenTab>(storage: SurfaceStorage, name: string, isTab: (row: OpenTab) => row is T): Tabs<T> {
  try {
    const stored: unknown = JSON.parse(storage.get(name) ?? 'null');
    if (!isRecord(stored)) return noTabs();
    const tabs = firstOfEach(rowsOf(stored.tabs).filter(isOpenTab).filter(isTab));
    const groups = firstOfEach(rowsOf(stored.groups).filter(isGroup));
    const active = tabs.find((tab) => tab.id === stored.active) ?? tabs[0];
    return showTab(arranged({ ...noTabs<T>(), tabs, groups }), active?.id);
  } catch (error) {
    console.error('Failed to read the stored tabs:', error);
    return noTabs();
  }
}
