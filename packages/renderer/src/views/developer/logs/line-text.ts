import type { LogLine } from '@apackdev/host/fe';
import { formatDate, formatTime } from '@apackdev/ui/format';

/** A line as text, to be put into a mail or a file: what the page shows of it, and what it has when it is opened */
export function lineText({ at, level, source, message, data, stack }: LogLine): string {
  const when = at === undefined ? '' : `${new Date(at).toISOString()} `;
  const start = `${when}${level.toUpperCase()} ${source === undefined ? '' : `[${source}] `}${message}`;
  const held = data === undefined ? [] : [typeof data === 'string' ? data : JSON.stringify(data, null, 2)];
  return [start, ...held, ...(stack === undefined ? [] : [stack])].join('\n');
}

/** When something was logged: the time alone for today */
export function lineTime(at: number): string {
  const time = formatTime(at, { seconds: true });
  return new Date(at).toDateString() === new Date().toDateString() ? time : `${formatDate(at)}, ${time}`;
}
