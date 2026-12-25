// The rows of what a search found: the files, and under each the lines it was found in.
import type { Read } from '@apackdev/state';
import type { TreeNode } from '@apackdev/ui/design/Tree';
import type { SearchMatch, SearchResult } from '#features/code/be/types.ts';
import { lastNameOf } from '../../utils/file-paths.ts';

export type Found =
  | { kind: 'file'; path: string; /** In how many places it was found there */ count: number }
  | { kind: 'line'; path: string; match: Read<SearchMatch>; /** The line as its row has it */ text: string; ranges: [number, number][] };

export type FoundNode = TreeNode<Found>;

export const countOf = ({ matches }: Read<SearchResult>): number => matches.reduce((sum, { ranges }) => sum + ranges.length, 0);

/** The most of a line that stands before what was found in it, which is to be seen in a narrow panel */
const BEFORE_FOUND = 24;

/** A line from where its text begins, or where that is far from what was found, from a word shortly before it */
function shownLine({ lineText, ranges }: Read<SearchMatch>): { text: string; ranges: [number, number][] } {
  const first = ranges[0]?.start ?? 0;
  const indent = Math.min(lineText.length - lineText.trimStart().length, first);
  const isCut = first - indent > BEFORE_FOUND;
  const near = first - BEFORE_FOUND;
  // A line may have no word that begins there, as one of a file that was made small
  const from = isCut ? near + Math.max(0, lineText.slice(near, first).search(/(?<=\s)\S/)) : indent;
  const mark = isCut ? '…' : '';
  const moved = mark.length - from;
  return { text: mark + lineText.slice(from), ranges: ranges.map(({ start, end }) => [start + moved, end + moved]) };
}

const nodeOf = (result: Read<SearchResult>): FoundNode => {
  const { path, matches } = result;
  return {
    id: path,
    name: lastNameOf(path),
    data: { kind: 'file', path, count: countOf(result) },
    children: matches.map((match) => {
      const shown = shownLine(match);
      // Nothing can be under a file, so that this is no other row's
      return { id: `${path}/${match.line}`, name: shown.text, data: { kind: 'line', path, match, ...shown } };
    }),
  };
};

/**
 * Makes the rows of what was found, as many as are asked for: a search may find thousands of lines, and a person looks at
 * the first of them. Each file's are made once, so that none is drawn again as more are found.
 */
export function createRows(): (results: readonly Read<SearchResult>[], folded: ReadonlySet<string>, most: number) => FoundNode[] {
  const made = new WeakMap<Read<SearchResult>, FoundNode>();

  return (results, folded, most) => {
    const rows: FoundNode[] = [];
    let left = most;
    for (const result of results) {
      if (left <= 0) break;
      const node = made.get(result) ?? nodeOf(result);
      made.set(result, node);
      const lines = folded.has(result.path) ? 0 : result.matches.length;
      rows.push(lines < left ? node : { ...node, children: node.children!.slice(0, left) });
      left -= 1 + lines;
    }
    return rows;
  };
}
