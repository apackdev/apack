// What the header of a reply's tools says they do, did or wait to do, read from what is listed below it: nothing stores it.
import { formatCount, formatDuration } from '@apackdev/ui/format';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import type { ToolKind } from '#features/threads/entities.ts';

interface Words {
  doing: string;
  did: string;
  /** What it waits to do */
  toDo: string;
  /** What is counted, and several of it where that takes more than an `s` */
  of: [one: string, many?: string];
}

const WORDS: Readonly<Record<ToolKind, Words>> = {
  read: { doing: 'Reading', did: 'Read', toDo: 'read', of: ['file'] },
  write: { doing: 'Writing', did: 'Wrote', toDo: 'write', of: ['file'] },
  edit: { doing: 'Editing', did: 'Edited', toDo: 'edit', of: ['file'] },
  search: { doing: 'Running', did: 'Ran', toDo: 'run', of: ['search', 'searches'] },
  fetch: { doing: 'Fetching', did: 'Fetched', toDo: 'fetch', of: ['page'] },
  run: { doing: 'Running', did: 'Ran', toDo: 'run', of: ['command'] },
  delegate: { doing: 'Delegating', did: 'Delegated', toDo: 'delegate', of: ['task'] },
};
const ANY: Words = { doing: 'Running', did: 'Ran', toDo: 'run', of: ['tool'] };

/** From when on a command that runs says for how long, in seconds */
const LONG = 5;

/** How the tools of a reply stand. While they wait, the user is asked something, and those that aren't over wait for that */
export type ToolsState = 'streaming' | 'waiting' | 'done' | 'error';

export function labelOf(entries: readonly ToolActivityEntry[], state: ToolsState, phase?: string): string {
  const isRunning = state === 'streaming';
  const atWork = phase === 'plan' ? 'Planning' : 'Working';
  if (entries.length === 0) return isRunning ? atWork : 'No activity';
  if (isRunning) {
    const [only, another] = counted(entries, 'doing');
    return ofTheOnlyCommand(entries) ?? (another ? atWork : only);
  }

  const those = (...statuses: ToolActivityEntry['status'][]) => entries.filter(({ status }) => statuses.includes(status));
  const done = those('ok', 'error');
  const failed = those('error');
  const denied = those('denied');
  const stopped = those('stopped');
  const waiting = those('running');
  const said = [
    done.length > 0 && inShort(done, 'did'),
    failed.length > 0 && formatCount(failed.length, 'error'),
    denied.length > 0 && `${formatCount(denied.length, 'tool')} denied`,
    stopped.length > 0 && `${formatCount(stopped.length, 'tool')} stopped`,
    waiting.length > 0 && `waiting to ${inShort(waiting, 'toDo')}`,
  ];
  const line = said.filter(Boolean).join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** What the tools of each kind do, did or wait to do, with how many of it */
function counted(entries: readonly ToolActivityEntry[], how: 'doing' | 'did' | 'toDo'): string[] {
  const counts = new Map<Words, number>();
  for (const { kind } of entries) {
    const words = kind ? WORDS[kind] : ANY;
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return [...counts].map(([words, count]) => `${words[how]} ${formatCount(count, ...words.of)}`);
}

/** That of all of them in one: more than two kinds are only counted */
function inShort(entries: readonly ToolActivityEntry[], how: 'did' | 'toDo'): string {
  const [first, second, another] = counted(entries, how);
  if (another) return `${ANY[how]} ${formatCount(entries.length, ...ANY.of)}`;
  return second ? `${first}, ${second.toLowerCase()}` : first;
}

/** Of a command that is all that runs, with how long it has: one that takes its time is told from one that is stuck */
function ofTheOnlyCommand(entries: readonly ToolActivityEntry[]): string | undefined {
  const [only, another] = entries.filter(({ status }) => status === 'running');
  if (only?.kind !== 'run' || another) return undefined;
  const seconds = Math.round((only.durationMs ?? 0) / 1000);
  if (seconds < LONG) return 'Running a command';
  return `Running a command (${seconds < 60 ? `${seconds} s` : formatDuration(seconds * 1000)})`;
}
