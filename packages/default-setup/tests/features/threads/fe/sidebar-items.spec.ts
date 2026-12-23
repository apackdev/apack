// How the sidebar of the chat parts the threads
import { describe, expect, it } from 'vitest';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { sidebarItems } from '#features/threads/fe/chat/sidebar-items.ts';
import type { ThreadItem } from '#features/threads/fe/components/ThreadList.vue';

/** The day after the clocks went back in New York, and the week they did in London: a day isn't always 24 hours */
const NOW = new Date(2026, 10, 2, 15, 30).getTime();
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 10, day, hours, minutes).getTime();

const thread = (topic: string, usedAt: number, more: Partial<ThreadRow> = {}) =>
  ({ id: `Thread-${topic}`, shortCode: 'THR-1', topic, status: 'Open', tags: [], state: 'idle', usedAt, ...more }) as ThreadRow;
const group = (id: string, isPinned = false) => ({ id, name: id, color: 'blue' as const, isPinned });

/** The headings, each with what is under it */
const parted = (items: readonly ThreadItem[]): unknown[] =>
  items.map((item) => ('items' in item ? [item.name, ...parted(item.items)] : item.topic));
const without = { tabs: [], groups: [], threads: {} };

describe('the sidebar', () => {
  it('has the threads under the day they were last used, and no heading with nothing under it', () => {
    const threads = [
      thread('just now', NOW),
      thread('at midnight', at(2, 0)),
      thread('late yesterday', at(1, 23, 59)),
      thread('early yesterday', at(1, 0)),
      thread('two days ago', at(0, 23)),
      thread('a week ago', at(-5, 0)),
      thread('longer ago', at(-6, 23, 59)),
    ];
    expect(parted(sidebarItems(threads, without, NOW))).toEqual([
      ['Today', 'just now', 'at midnight'],
      ['Yesterday', 'late yesterday', 'early yesterday'],
      ['Previous 7 days', 'two days ago', 'a week ago'],
      ['Older', 'longer ago'],
    ]);
    expect(parted(sidebarItems(threads.slice(-1), without, NOW))).toEqual([['Older', 'longer ago']]);
    expect(sidebarItems([], without, NOW)).toEqual([]);
  });

  it('has the pinned ones first, with the groups of tabs that are pinned, and a thread of a group nowhere else', () => {
    const [kept, plan, review, note] = [
      thread('Kept', NOW, { pinned: true }),
      thread('Plan', NOW, { pinned: true }),
      thread('Review', NOW),
      thread('Note', NOW),
    ];
    const bar = {
      tabs: [
        { id: note.id },
        { id: plan.id, group: 'Release', isPinned: true },
        { id: review.id, group: 'Reviews' },
        { id: 'Thread-unread' as const, group: 'Reviews' },
      ],
      groups: [group('Reviews'), group('Release', true), group('Empty')],
      threads: { [plan.id]: plan, [review.id]: review, [note.id]: note },
    };
    expect(parted(sidebarItems([kept, plan, review, note], bar, NOW))).toEqual([
      ['Pinned', ['Release', 'Plan'], 'Kept'],
      ['Reviews', 'Review'],
      ['Today', 'Note'],
    ]);
  });
});
