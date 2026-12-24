// Texts that more than one hand wrote, put together.

/**
 * What two people made of one text, as one: `theirs` and `mine` were both `base` once, and each line is kept, changed or
 * gone as whoever touched it left it. Nothing where both changed the same lines, each in a way of their own. Lines both
 * put in the same place are all kept, theirs first.
 */
export function mergeText(base: string, theirs: string, mine: string): string | undefined {
  const [lines, theirLines, myLines] = [base, theirs, mine].map((text) => text.split('\n'));
  const isSame = (a: string, b: string) => a === b;
  const merged = mergeLists(
    { items: theirLines, changes: changesBetween(lines, theirLines, isSame) },
    { items: myLines, changes: changesBetween(lines, myLines, isSame) },
    { isSame, onClash: () => undefined },
  );
  return merged?.join('\n');
}

/**
 * What an editor made of a Markdown text, with every block nobody edited spelled as it was. An editor writes the whole
 * text its own way, and changes a file from elsewhere all over for one letter typed into it: `* one` becomes `- one`, and
 * a comment it doesn't show is gone.
 *
 * `source` is the text the editor was given, `written` what it writes for that text, and `next` what it writes now. Blocks
 * of the first two that hold the same words are the same block.
 */
export function keepSpelling(source: string, written: string, next: string): string {
  if (!next.trim()) return next;
  const [given, before, now] = [source, written, next].map(blocksOf);
  const isSame = (a: Block, b: Block) => a.text === b.text;
  const merged = mergeLists<Block>(
    { items: given, changes: changesBetween(before, given, (a, b) => a.words === b.words) },
    { items: now, changes: changesBetween(before, now, isSame) },
    { isSame, onClash: (mine) => mine },
  );
  const pieces = merged.map((block, index) => {
    const following = merged[index + 1];
    if (!following) return block.text;
    // Without an empty line, two blocks are two only as long as they are those two
    return block.text + (following === block.next || /\n\s*\n/.test(block.gap) ? block.gap : '\n\n');
  });
  return pieces.join('') + given.at(-1)!.gap;
}

/** A piece of a Markdown text that is one to its reader: a paragraph, a heading, a list with all its items, some code */
interface Block {
  text: string;
  /** What is between it and the next, or after the last */
  gap: string;
  next?: Block;
  /** What it says, which stays as it is however it is spelled */
  words: string;
}

const FENCE = /^(?:`{3,}|~{3,})/;
const KINDS = { heading: /^#{1,6}(?:\s|$)/, list: /^(?:[-*+]|\d+[.)])(?:\s|$)/, quote: /^>/, comment: /^<!--/, code: FENCE };
type BlockKind = keyof typeof KINDS | 'text';

const kindOf = (line: string): BlockKind => (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((kind) => KINDS[kind].test(line)) ?? 'text';

function blocksOf(markdown: string): Block[] {
  const pieces: { lines: string[]; kind: BlockKind }[] = [];
  /** What closes the code the lines are in */
  let fence: string | undefined;
  let isAfterEmpty = false;
  for (const line of markdown.split('\n')) {
    const isEmpty = !line.trim();
    const kind = kindOf(line);
    const current = pieces.at(-1);
    const goesOn = (): boolean => {
      if (fence !== undefined || isEmpty) return true;
      if (isAfterEmpty) return /^\s/.test(line) || (kind === 'list' && current!.kind === 'list');
      if (kind === 'heading' || kind === 'code' || current!.kind === 'heading' || current!.kind === 'code') return false;
      return kind === 'text' || kind === current!.kind;
    };
    if (current && goesOn()) current.lines.push(line);
    else pieces.push({ lines: [line], kind });
    if (fence !== undefined) fence = line.startsWith(fence) && !line.slice(fence.length).trim() ? undefined : fence;
    else fence = FENCE.exec(line)?.[0];
    isAfterEmpty = isEmpty;
  }
  const blocks = pieces.map(({ lines }, index): Block => {
    const whole = lines.join('\n') + (index < pieces.length - 1 ? '\n' : '');
    const text = whole.trimEnd();
    return { text, gap: whole.slice(text.length), words: wordsOf(text) };
  });
  for (const [index, block] of blocks.entries()) block.next = blocks[index + 1];
  return blocks;
}

/** The letters of a block, without where its links lead, or the signs of one that has no letters */
function wordsOf(text: string): string {
  const said = text.replace(/\]\([^)]*\)|\]\[[^\]]*\]/g, ']');
  return said.replace(/[^\p{L}]/gu, '') || said.replace(/\s/g, '').replace(/[-*_]+/g, '-');
}

/** A part of one list that became another: `base[start, end)` is `next[from, to)` */
interface Change {
  start: number;
  end: number;
  from: number;
  to: number;
}

/** What a list became, and what changed on the way */
interface Side<T> {
  items: readonly T[];
  changes: readonly Change[];
}

interface MergeRules<T, Clash> {
  isSame(a: T, b: T): boolean;
  /** What to take where both changed the same items, or nothing when the two can't be put together */
  onClash(mine: readonly T[]): readonly T[] | Clash;
}

/** One list out of two that were made from the same one. What neither changed is written as it is in `theirs` */
function mergeLists<T, Clash extends undefined = never>(theirs: Side<T>, mine: Side<T>, rules: MergeRules<T, Clash>): T[] | Clash {
  const merged: T[] = [];
  let done = 0;
  /** From an item's place in the base to its place on each side */
  const shifts = [0, 0];
  for (const { start, end, last } of regionsOf(theirs.changes, mine.changes)) {
    merged.push(...theirs.items.slice(done + shifts[0], start + shifts[0]));
    const [theirPart, myPart] = [theirs, mine].map(({ items }, side) => {
      const from = start + shifts[side];
      const change = last[side];
      if (change) shifts[side] = change.to - change.end;
      return items.slice(from, end + shifts[side]);
    });
    done = end;
    if (!last[0] || !last[1]) merged.push(...(last[1] ? myPart : theirPart));
    else if (myPart.length === theirPart.length && myPart.every((item, index) => rules.isSame(item, theirPart[index])))
      merged.push(...myPart);
    else if (start === end) merged.push(...theirPart, ...myPart);
    else {
      const settled = rules.onClash(myPart);
      if (!settled) return settled;
      merged.push(...settled);
    }
  }
  merged.push(...theirs.items.slice(done + shifts[0]));
  return merged;
}

/** A part of the base that one side changed, or both, with the last change of each in it */
interface Region {
  start: number;
  end: number;
  last: [theirs?: Change, mine?: Change];
}

/** The changes of both sides from start to end. Those that share an item are one region, and those that only touch are two */
function regionsOf(...sides: readonly (readonly Change[])[]): Region[] {
  const changes = sides
    .flatMap((side, index) => side.map((change) => ({ change, side: index })))
    .toSorted((a, b) => a.change.start - b.change.start || a.change.end - b.change.end);
  const regions: Region[] = [];
  for (const { change, side } of changes) {
    const { start, end } = change;
    let region = regions.at(-1);
    if (!region || (start >= region.end && (start !== region.start || end !== region.end))) {
      regions.push((region = { start, end, last: [] }));
    }
    region.end = Math.max(region.end, end);
    region.last[side] = change;
  }
  return regions;
}

/** Lists that differ in more pairs of items than this aren't compared one by one: what differs is one change */
const MOST_PAIRS = 4_000_000;

/** What turns one list into another, with as many items kept as can be */
function changesBetween<T>(base: readonly T[], next: readonly T[], isSame: (a: T, b: T) => boolean): Change[] {
  let first = 0;
  while (first < base.length && first < next.length && isSame(base[first], next[first])) first++;
  let [end, to] = [base.length, next.length];
  while (end > first && to > first && isSame(base[end - 1], next[to - 1])) [end, to] = [end - 1, to - 1];
  const [rows, columns] = [end - first, to - first];
  if (rows === 0 && columns === 0) return [];
  if (rows * columns > MOST_PAIRS) return [{ start: first, end, from: first, to }];

  const isKept = (row: number, column: number) => row < rows && column < columns && isSame(base[first + row], next[first + column]);
  // How many items can be kept from a row and a column on
  const most = new Uint16Array((rows + 1) * (columns + 1));
  const at = (row: number, column: number) => row * (columns + 1) + column;
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      most[at(row, column)] = isKept(row, column)
        ? most[at(row + 1, column + 1)] + 1
        : Math.max(most[at(row + 1, column)], most[at(row, column + 1)]);
    }
  }
  const changes: Change[] = [];
  let [row, column] = [0, 0];
  while (row < rows || column < columns) {
    const change = { start: first + row, from: first + column };
    while ((row < rows || column < columns) && !isKept(row, column)) {
      if (column === columns || (row < rows && most[at(row + 1, column)] >= most[at(row, column + 1)])) row++;
      else column++;
    }
    if (first + row > change.start || first + column > change.from) changes.push({ ...change, end: first + row, to: first + column });
    while (isKept(row, column)) [row, column] = [row + 1, column + 1];
  }
  return changes;
}
