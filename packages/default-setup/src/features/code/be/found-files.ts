// Which files of a folder are meant by what was typed, the likeliest first, and where in their names that is.
import type { Mark } from '@apackdev/sdk/define';

/** A file that has all that was typed, with the parts of its name and of its folder that do */
export interface FoundFile {
  /** From the folder that was searched: `src/fe/state.ts` */
  readonly path: string;
  /** `state.ts` */
  readonly name: string;
  readonly nameMarks: readonly Mark[];
  /** `src/fe`, or nothing at the top */
  readonly folder: string;
  readonly folderMarks: readonly Mark[];
}

/** A path as it is looked through */
interface Place {
  readonly path: string;
  /** The same in small letters, each where it is in `path` */
  readonly small: string;
  /** Where its name begins */
  readonly nameAt: number;
}

interface Fit {
  /** How well it answers. More is better, and only the order means something */
  readonly score: number;
  readonly marks: readonly Mark[];
}

const isLetter = (text: string, at: number): boolean => /[\p{L}\p{N}]/u.test(text[at] ?? '');
const isCapital = (text: string, at: number): boolean => /\p{Lu}/u.test(text[at] ?? '');

/** Whether a word begins there: after punctuation or a space, or at the capital of `openFile` */
const beginsWord = (path: string, at: number): boolean => !isLetter(path, at - 1) || (isCapital(path, at) && !isCapital(path, at - 1));

/** Where in the text from `from` a word is written whole: where it begins a word, before anywhere else */
function wholeAt({ path, small }: Place, word: string, from: number): { at: number; isWord: boolean } | undefined {
  let first: number | undefined;
  for (let at = small.indexOf(word, from); at !== -1; at = small.indexOf(word, at + 1)) {
    if (beginsWord(path, at)) return { at, isWord: true };
    first ??= at;
  }
  return first === undefined ? undefined : { at: first, isWord: false };
}

/**
 * What a part costs that begins there: least at a word's beginning. Elsewhere only in the name, which is short: in folders
 * as deep as they are, the letters of any word are found somewhere
 */
function costOfPart({ path, nameAt }: Place, at: number): number {
  if (beginsWord(path, at)) return 1;
  return at >= nameAt ? 3 : Infinity;
}

/** The letters of a word in as few parts as can be, one after another and as near to the name: `fest` in `fe/state.ts` */
function inParts(place: Place, word: string): Fit | undefined {
  const { small } = place;
  interface Parts {
    readonly cost: number;
    readonly marks: readonly Mark[];
  }
  const NONE: Parts = { cost: Infinity, marks: [] };
  const known = new Map<number, Parts>();
  /** The cheapest parts for the letters from this one on, none of them before `from` */
  function partsOf(letter: number, from: number): Parts {
    if (letter === word.length) return { cost: 0, marks: [] };
    const key = letter * small.length + from;
    const before = known.get(key);
    if (before) return before;
    let best = NONE;
    for (let at = small.lastIndexOf(word[letter]!); at >= from; at = at === 0 ? -1 : small.lastIndexOf(word[letter]!, at - 1)) {
      const cost = costOfPart(place, at);
      if (cost >= best.cost) continue;
      for (let length = 1; small[at + length - 1] === word[letter + length - 1] && letter + length <= word.length; length++) {
        const rest = partsOf(letter + length, at + length);
        if (cost + rest.cost < best.cost) best = { cost: cost + rest.cost, marks: [[at, at + length], ...rest.marks] };
      }
    }
    known.set(key, best);
    return best;
  }
  const { cost, marks } = partsOf(0, 0);
  return cost === Infinity ? undefined : { score: 1 / cost, marks };
}

/** Whether the letters are there in this order at all, which is quickly said of most files */
function hasLetters({ small }: Place, word: string): boolean {
  let at = -1;
  for (const letter of word) {
    at = small.indexOf(letter, at + 1);
    if (at === -1) return false;
  }
  return true;
}

function fitOf(place: Place, word: string): Fit | undefined {
  const { small, nameAt } = place;
  const whole = (score: number, at: number): Fit => ({ score, marks: [[at, at + word.length]] });
  const inName = wholeAt(place, word, nameAt);
  if (inName) {
    const { at, isWord } = inName;
    if (at !== nameAt) return whole(isWord ? 5 : 4, at);
    const after = small.slice(nameAt + word.length);
    // `state` is `state.ts` before it is `state.spec.ts` or `stateful.ts`
    return whole(after === '' ? 8 : /^\.[^.]*$/.test(after) ? 7 : 6, at);
  }
  const inPath = wholeAt(place, word, 0);
  if (inPath) return whole(inPath.isWord ? 3 : 2, inPath.at);
  return hasLetters(place, word) ? inParts(place, word) : undefined;
}

/** The marks between two places, counted from the first */
const within = (marks: readonly Mark[], from: number, to: number): Mark[] =>
  marks
    .map(([start, end]): Mark => [Math.max(start, from) - from, Math.min(end, to) - from])
    .filter(([start, end]) => start < end)
    .sort(([one], [other]) => one - other);

function foundFile({ path, nameAt }: Place, marks: readonly Mark[]): FoundFile {
  const folderEnd = Math.max(nameAt - 1, 0);
  return {
    path,
    name: path.slice(nameAt),
    nameMarks: within(marks, nameAt, path.length),
    folder: path.slice(0, folderEnd),
    folderMarks: within(marks, 0, folderEnd),
  };
}

function placeOf(path: string): Place {
  const small = path.toLowerCase();
  // A few letters are longer when they are small, and the marks would be beside what they mark
  return { path, small: small.length === path.length ? small : path, nameAt: path.lastIndexOf('/') + 1 };
}

/**
 * The files whose path has every word that was typed: written whole in the name before the folders, and letter by letter
 * last. Among equals those opened last come first, then the shortest path. With nothing typed it is all of them, those opened
 * last first.
 */
export function rankFiles(
  paths: readonly string[],
  {
    text,
    limit,
    opened,
  }: { text: string; limit: number; /** The paths of files that were opened, the last one first */ opened: readonly string[] },
): FoundFile[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const openedAt = new Map(opened.map((path, index) => [path, index]));
  const found: { place: Place; score: number; marks: Mark[]; age: number }[] = [];
  for (const path of paths) {
    const place = placeOf(path);
    const fits = words.map((word) => fitOf(place, word));
    if (!fits.every((fit) => fit !== undefined)) continue;
    found.push({
      place,
      score: fits.reduce((sum, { score }) => sum + score, 0),
      marks: fits.flatMap(({ marks }) => marks),
      age: openedAt.get(path) ?? Infinity,
    });
  }
  return found
    .sort(
      (one, other) =>
        other.score - one.score
        || (one.age === other.age ? 0 : one.age - other.age)
        || one.place.path.length - other.place.path.length
        || (one.place.path < other.place.path ? -1 : 1),
    )
    .slice(0, limit)
    .map(({ place, marks }) => foundFile(place, marks));
}
