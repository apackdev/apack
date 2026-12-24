import type { TabGroupColor } from '@apackdev/sdk/fe';
import type { Component } from 'vue';

export interface StripTab {
  id: string;
  name: string;
  icon?: Component;
  /** More than its name says, such as the path of a file */
  title?: string;
  /** The id of the group it is in */
  group?: string;
  /** Kept in a row of its own, over the others */
  isPinned?: boolean;
  /** Shown until something else is, unless it is kept */
  isPreview?: boolean;
  /** It holds changes that aren't saved */
  isUnsaved?: boolean;
  /** Work goes on in it */
  isBusy?: boolean;
}

export interface StripGroup {
  id: string;
  name: string;
  color: TabGroupColor;
  isCollapsed?: boolean;
  isPinned?: boolean;
}

/** Where a tab, or a group with its tabs, goes: before a tab, or at the end of its row */
export interface TabMove {
  id: string;
  isGroup: boolean;
  before: string | undefined;
  /** The group a tab is then in */
  group: string | undefined;
  isPinned: boolean;
}

/** Tabs that stand together: a group's, or those of no group that follow each other */
export interface TabRun {
  group: StripGroup | undefined;
  tabs: StripTab[];
}

export interface TabRow {
  isPinned: boolean;
  runs: TabRun[];
}

/**
 * The rows of a strip, the pinned one first: the tabs in their order, a group with all of its own where the first of
 * them is. A group with no tab in it isn't drawn, nor is a row with nothing in it.
 */
export function tabRows(tabs: readonly StripTab[], groups: readonly StripGroup[]): TabRow[] {
  const groupOf = (tab: StripTab) => groups.find((group) => group.id === tab.group);
  const isPinned = (tab: StripTab) => (groupOf(tab) ?? tab).isPinned === true;
  const rows = [true, false].map((pinned): TabRow => {
    const runs: TabRun[] = [];
    for (const tab of tabs) {
      if (isPinned(tab) !== pinned) continue;
      const group = groupOf(tab);
      const run = group ? runs.find((other) => other.group === group) : runs.at(-1);
      if (run && run.group === group) run.tabs.push(tab);
      else runs.push({ group, tabs: [tab] });
    }
    return { isPinned: pinned, runs };
  });
  return rows.filter((row) => row.runs.length > 0);
}

const tabsOf = (row: TabRow): StripTab[] => row.runs.flatMap((run) => run.tabs);

/** The first tab after this one in its row that isn't of the group, or isn't the tab, being moved */
function nextAfter(row: TabRow, id: string, isMoved: (tab: StripTab) => boolean): string | undefined {
  const tabs = tabsOf(row);
  return tabs.slice(tabs.findIndex((tab) => tab.id === id) + 1).find((tab) => !isMoved(tab))?.id;
}

/** What is dropped on: one half of a tab, the front of a group's label or the label itself, or the end of a row */
export type TabTarget = { tab: string; half: 'before' | 'after' } | { group: string; half: 'before' | 'inside' } | { end: true };

/** Where what is dragged goes when it is dropped there, and `undefined` where it can't */
export function moveTo(row: TabRow, dragged: { id: string; isGroup: boolean }, target: TabTarget): TabMove | undefined {
  const isMoved = (tab: StripTab) => (dragged.isGroup ? tab.group === dragged.id : tab.id === dragged.id);
  const to = { ...dragged, isPinned: row.isPinned };
  if ('end' in target) return { ...to, before: undefined, group: undefined };

  const run = row.runs.find(({ group, tabs }) =>
    'tab' in target ? tabs.some((tab) => tab.id === target.tab) : group?.id === target.group,
  );
  if (!run || (dragged.isGroup && run.group?.id === dragged.id)) return undefined;
  const first = run.tabs[0].id;
  const last = run.tabs[run.tabs.length - 1].id;

  if ('group' in target) {
    const isInside = target.half === 'inside' && !dragged.isGroup;
    return {
      ...to,
      before: run.tabs.find((tab) => !isMoved(tab))?.id ?? nextAfter(row, last, isMoved),
      group: isInside ? target.group : undefined,
    };
  }
  if (!dragged.isGroup && target.tab === dragged.id) return undefined;
  // A group goes beside another, never into it
  const isWhole = dragged.isGroup && run.group !== undefined;
  const beside = isWhole ? (target.half === 'before' ? first : last) : target.tab;
  const before = target.half === 'before' ? beside : nextAfter(row, beside, isMoved);
  return { ...to, before, group: dragged.isGroup ? undefined : run.group?.id };
}

/**
 * Where a key moves a tab: one place along its row, which takes it into the group beside it and out of its own. A group
 * that is folded is stepped over.
 */
export function stepTab(rows: readonly TabRow[], id: string, by: 1 | -1): TabMove | undefined {
  const row = rows.find((other) => tabsOf(other).some((tab) => tab.id === id));
  const at = row?.runs.findIndex((run) => run.tabs.some((tab) => tab.id === id)) ?? -1;
  if (!row || at === -1) return undefined;
  const run = row.runs[at];
  const dragged = { id, isGroup: false };
  const beside = run.tabs[run.tabs.findIndex((tab) => tab.id === id) + by];
  const half = by === 1 ? 'after' : 'before';
  if (beside) return moveTo(row, dragged, { tab: beside.id, half });

  const to = { ...dragged, isPinned: row.isPinned };
  const ids = tabsOf(row).map((tab) => tab.id);
  const after = ids[ids.indexOf(id) + 1];
  // At the edge of its own group it leaves it, and stays where it is
  if (run.group) return { ...to, before: after, group: undefined };

  const next = row.runs[at + by];
  if (!next) return undefined;
  const isEntered = next.group && !next.group.isCollapsed;
  if (by === -1) return { ...to, before: isEntered ? after : next.tabs[0].id, group: isEntered ? next.group?.id : undefined };
  const last = next.tabs[next.tabs.length - 1].id;
  return { ...to, before: isEntered ? next.tabs[0].id : ids[ids.indexOf(last) + 1], group: isEntered ? next.group?.id : undefined };
}

type Placed = Pick<StripTab, 'id' | 'group' | 'isPinned'>;

/** The tabs with those of a group beside each other, where the first of them is, which is how they are drawn */
export function gathered<T extends Placed>(tabs: readonly T[]): T[] {
  return tabs.flatMap((tab, index) => {
    if (tab.group === undefined) return [tab];
    const isFirst = tabs.findIndex((other) => other.group === tab.group) === index;
    return isFirst ? tabs.filter((other) => other.group === tab.group) : [];
  });
}

/**
 * The tabs as they are after a move, those of a group beside each other. A tab takes the group and the row it was moved
 * to; the tabs of a group keep theirs, and the group's own `isPinned` is for whoever holds the groups to change.
 */
export function moveTab<T extends Placed>(tabs: readonly T[], move: TabMove): T[] {
  const isMoved = (tab: T) => (move.isGroup ? tab.group === move.id : tab.id === move.id);
  const shown = gathered(tabs);
  const moved = shown.filter(isMoved).map((tab) => (move.isGroup ? tab : { ...tab, group: move.group, isPinned: move.isPinned }));
  const others = shown.filter((tab) => !isMoved(tab));
  const at = others.findIndex((tab) => tab.id === move.before);
  return gathered(at === -1 ? [...others, ...moved] : [...others.slice(0, at), ...moved, ...others.slice(at)]);
}
