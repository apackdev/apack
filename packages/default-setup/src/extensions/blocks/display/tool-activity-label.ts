// What the header of a reply's tools says they do, or did, read from what is listed below it: nothing stores it.
import { formatCount, formatDuration } from '@apackdev/ui/format';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import type { ToolKind } from '#features/threads/entities.ts';

interface Words {
  doing: string;
  did: string;
  /** What is counted, and several of it where that takes more than an `s` */
  of: [one: string, many?: string];
}

const WORDS: Readonly<Record<ToolKind, Words>> = {
  read: { doing: 'Reading', did: 'Read', of: ['file'] },
  write: { doing: 'Writing', did: 'Wrote', of: ['file'] },
  edit: { doing: 'Editing', did: 'Edited', of: ['file'] },
  search: { doing: 'Running', did: 'Ran', of: ['search', 'searches'] },
  fetch: { doing: 'Fetching', did: 'Fetched', of: ['page'] },
  run: { doing: 'Running', did: 'Ran', of: ['command'] },
  delegate: { doing: 'Delegating', did: 'Delegated', of: ['task'] },
};
const ANY: Words = { doing: 'Running', did: 'Ran', of: ['tool'] };

/** From when on a command that runs says for how long, in seconds */
const LONG = 5;

type State = 'streaming' | 'done' | 'error';

export function labelOf(entries: readonly ToolActivityEntry[], state: State, phase?: string): string {
  const isRunning = state === 'streaming';
  const atWork = phase === 'plan' ? 'Planning' : 'Working';
  if (entries.length === 0) return isRunning ? atWork : 'No activity';

  const counts = new Map<Words, number>();
  for (const { kind } of entries) {
    const words = kind ? WORDS[kind] : ANY;
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  const each = [...counts].map(([{ doing, did, of }, count]) => `${isRunning ? doing : did} ${formatCount(count, ...of)}`);
  if (isRunning) return ofTheOnlyCommand(entries) ?? (each.length === 1 ? each[0] : atWork);

  const [first, second] = each;
  const all = each.length > 2 ? `Ran ${formatCount(entries.length, 'tool')}` : second ? `${first}, ${second.toLowerCase()}` : first;
  const failed = entries.filter(({ status }) => status === 'error').length;
  return failed > 0 ? `${all} · ${formatCount(failed, 'error')}` : all;
}

/** Of a command that is all that runs, with how long it has: one that takes its time is told from one that is stuck */
function ofTheOnlyCommand(entries: readonly ToolActivityEntry[]): string | undefined {
  const [only, another] = entries.filter(({ status }) => status === 'running');
  if (only?.kind !== 'run' || another) return undefined;
  const seconds = Math.round((only.durationMs ?? 0) / 1000);
  if (seconds < LONG) return 'Running a command';
  return `Running a command (${seconds < 60 ? `${seconds} s` : formatDuration(seconds * 1000)})`;
}
