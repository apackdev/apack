import { tabRows, type StripGroup, type StripTab } from '../../src/design/internal/tab-rows.ts';

/** A strip in one line: `[p] a | X(b c) d` is the pinned row, then the other, a group with its tabs in brackets */
export function drawnTabs(tabs: readonly Omit<StripTab, 'name'>[], groups: readonly StripGroup[]): string {
  const named = tabs.map((tab) => ({ name: tab.id, ...tab }));
  const rows = tabRows(named, groups).map(({ isPinned, runs }) => {
    const words = runs.map((run) => {
      const ids = run.tabs.map(({ id }) => id).join(' ');
      return run.group ? `${run.group.id}(${ids})` : ids;
    });
    return `${isPinned ? '[p] ' : ''}${words.join(' ')}`;
  });
  return rows.join(' | ');
}
