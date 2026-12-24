import type { DiffHunk } from '@apackdev/git';

/**
 * The lines a piece changes on the right side of the diff. The unchanged lines git puts around a change are in the piece too,
 * and are not among these. What is removed has no line there, and counts as the line it sat before.
 */
function changedLines(hunk: DiffHunk): { first: number; last: number } {
  const rows = hunk.patch.slice(hunk.patch.indexOf('\n@@ ') + 1).split('\n');
  const changed: number[] = [];
  let line = hunk.newStart;
  for (const row of rows.slice(1)) {
    if (row.startsWith('+') || row.startsWith('-')) changed.push(Math.max(1, line));
    if (row.startsWith('+') || row.startsWith(' ')) line++;
  }
  const first = changed[0] ?? Math.max(1, hunk.newStart);
  return { first, last: changed.at(-1) ?? first };
}

/** The line to show for a piece */
export const firstChangedLine = (hunk: DiffHunk): number => changedLines(hunk).first;

/** Where a piece is, as a person would say it */
export function hunkLines(hunk: DiffHunk): string {
  const { first, last } = changedLines(hunk);
  return first === last ? `line ${first}` : `lines ${first}–${last}`;
}
