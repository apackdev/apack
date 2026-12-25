// How the sidebar of the chat parts the threads: the pinned ones, the tabs' groups, and the rest by when they were last used.
import type { Read } from '@apackdev/state';
import { ALL_COLORS } from '@apackdev/sdk/fe';
import { dotOf } from '@apackdev/ui/design/dot-of';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import type { ThreadBranch, ThreadItem } from '../components/ThreadList.vue';
import type { ThreadsTabBarData } from '../state/tab-bar.ts';

type Bar = Read<Pick<ThreadsTabBarData, 'tabs' | 'groups' | 'threads'>>;
type Group = Bar['groups'][number];

export const groupDot = ({ color }: Pick<Group, 'color'>) => dotOf(`rgb(var(--tag-${ALL_COLORS.indexOf(color) + 1}))`);

/** `threads` as they are listed: the pinned ones first, then the last used first. A heading with nothing under it is left out */
export function sidebarItems(threads: readonly ThreadRow[], { tabs, groups, threads: open }: Bar, now: number): ThreadItem[] {
  const branchOf = (group: Group): ThreadBranch => ({
    id: group.id,
    name: group.name,
    icon: groupDot(group),
    items: tabs.flatMap((tab) => (tab.group === group.id ? (open[tab.id] ?? []) : [])),
  });
  const grouped = new Set(tabs.filter(({ group }) => group !== undefined).map(({ id }) => id));
  const others = threads.filter(({ id }) => !grouped.has(id));
  const rest = others.filter(({ pinned }) => !pinned);

  const today = new Date(now).setHours(0, 0, 0, 0);
  const daysBefore = (days: number) => new Date(today).setDate(new Date(today).getDate() - days);
  const sections = [
    { id: 'today', name: 'Today', since: today },
    { id: 'yesterday', name: 'Yesterday', since: daysBefore(1) },
    { id: 'week', name: 'Previous 7 days', since: daysBefore(7) },
    { id: 'older', name: 'Older', since: -Infinity },
  ];
  const sectionOf = ({ usedAt }: ThreadRow) => sections.find(({ since }) => usedAt >= since);

  return [
    {
      id: 'pinned',
      name: 'Pinned',
      items: [
        ...groups
          .filter(({ isPinned }) => isPinned)
          .map(branchOf)
          .filter(hasAny),
        ...others.filter(({ pinned }) => pinned),
      ],
    },
    ...groups.filter(({ isPinned }) => !isPinned).map(branchOf),
    ...sections.map((section) => ({ id: section.id, name: section.name, items: rest.filter((thread) => sectionOf(thread) === section) })),
  ].filter(hasAny);
}

const hasAny = ({ items }: ThreadBranch) => items.length > 0;
