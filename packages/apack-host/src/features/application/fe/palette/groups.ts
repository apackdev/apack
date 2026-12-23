// What the palette lists: with nothing typed what a person can do from where they are, and with a text what it finds.
import type { Mark, SearchHit } from '@apackdev/sdk/define';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import { describeAttention, type WindowAttention } from '../attention.ts';
import type { WindowCommand } from './commands.ts';
import { rank, type RankedItem } from './rank.ts';
import type { SearchSource, SourceAnswer } from './search.ts';

/** What a person chose, which closes the palette */
export type PaletteChoice =
  | { readonly kind: 'command'; readonly command: WindowCommand }
  | { readonly kind: 'surface'; readonly surface: string }
  | { readonly kind: 'hit'; readonly hit: SearchHit; readonly source: SearchSource }
  | { readonly kind: 'attention'; readonly item: WindowAttention };

export interface PaletteRow {
  /** Its own among all rows, and the same in every list it is in. The use of a command or a surface is counted by it */
  readonly key: string;
  readonly title: string;
  readonly titleMarks?: readonly Mark[];
  /** Beside the title: what it belongs to, or the words around what was found */
  readonly detail?: string;
  readonly detailMarks?: readonly Mark[];
  readonly shortcut?: Shortcut;
  /** What choosing it does. `more` lists the rest of one kind, with the palette still open */
  readonly choice: PaletteChoice | { readonly kind: 'more'; readonly within: SearchSource };
}

export interface PaletteGroup {
  readonly key: string;
  readonly label: string;
  /** Never none */
  readonly rows: readonly PaletteRow[];
}

/** What was typed, trimmed, and what the palette is narrowed to: `COMMANDS`, or one feature that is searched */
export interface PaletteInput {
  readonly text: string;
  readonly within?: SearchSource;
}

/** What there is to list */
export interface PaletteContents extends PaletteInput {
  readonly commands: readonly WindowCommand[];
  readonly surfaces: readonly { readonly ref: string; readonly label: string }[];
  /** The surface that is open. Its commands, and what it finds, come before the others' */
  readonly open: string;
  readonly attention: readonly WindowAttention[];
  readonly answers: readonly SourceAnswer[];
  /** How much a command or a surface was used, by the key of its row */
  readonly weight: (key: string) => number;
}

/** Everything there is to do, surfaces to go to among it. A `>` narrows the palette to it */
export const COMMANDS: SearchSource = { ref: 'commands', label: 'Commands' };
const SURFACES: SearchSource = { ref: 'surfaces', label: 'Surfaces' };

/** How many rows a kind has where it stands among others, and how many by itself */
const FEW = 5;
const MANY = 50;

/** The features to ask, and for how many hits. With nothing typed only the one the palette is narrowed to is, for what was used last */
export function searched(sources: readonly SearchSource[], { text, within }: PaletteInput) {
  if (within) return { sources: sources.filter(({ ref }) => ref === within.ref), limit: MANY };
  // One more than is shown says that there are more
  return { sources: text ? sources : [], limit: FEW + 1 };
}

const openFirst = <T>(all: readonly T[], isOpen: (one: T) => boolean): T[] => [...all.filter(isOpen), ...all.filter((one) => !isOpen(one))];

/** Something to do: what it is found by, and what it is listed under */
interface Doing extends RankedItem {
  readonly under: SearchSource;
  readonly row: PaletteRow;
}

function doings({ commands, surfaces, open }: PaletteContents): Doing[] {
  // What lasts as long as its keys are held can't be chosen in a list
  const listed = commands.filter(({ released }) => released === undefined);
  return [
    ...openFirst(listed, ({ surface }) => surface === open).map((command): Doing => {
      const { key, title, label, surface, shortcut } = command;
      return {
        key,
        title,
        label,
        under: { ref: surface, label },
        row: { key, title, detail: label, shortcut, choice: { kind: 'command', command } },
      };
    }),
    ...surfaces.map(({ ref: key, label }): Doing => {
      const row: PaletteRow = { key, title: `Go to ${label}`, choice: { kind: 'surface', surface: key } };
      return { key, title: label, label: 'Go to', under: SURFACES, row };
    }),
  ];
}

const attentionRow = (item: WindowAttention): PaletteRow => ({
  key: `attention:${item.key}`,
  title: item.title,
  detail: describeAttention(item),
  choice: { kind: 'attention', item },
});

const hitRow = (hit: SearchHit, source: SearchSource): PaletteRow => ({
  key: `hit:${source.ref}/${hit.id}`,
  title: hit.title,
  titleMarks: hit.titleMarks,
  detail: hit.detail,
  detailMarks: hit.detailMarks,
  choice: { kind: 'hit', hit, source },
});

const groupOf = ({ ref: key, label }: SearchSource, rows: readonly PaletteRow[]): PaletteGroup => ({ key, label, rows });

/** A group among others: its first rows, and one that lists the rest */
function fewOf(group: PaletteGroup): PaletteGroup {
  const { key, label, rows } = group;
  if (rows.length <= FEW) return group;
  const more: PaletteRow = { key: `more:${key}`, title: `More in ${label}`, choice: { kind: 'more', within: { ref: key, label } } };
  return { key, label, rows: [...rows.slice(0, FEW), more] };
}

const waiting = (items: readonly WindowAttention[]): PaletteGroup => ({
  key: 'attention',
  label: 'Needs you',
  rows: items.map(attentionRow),
});

const hitsOf = ({ source, hits }: SourceAnswer): PaletteGroup =>
  groupOf(
    source,
    hits.map((hit) => hitRow(hit, source)),
  );

/** With nothing typed: what is used most, what needs the person, and then everything there is to do under what it is of */
function offered(contents: PaletteContents): PaletteGroup[] {
  const { within, open, attention, weight } = contents;
  const all = doings(contents);
  const recent = all
    .filter(({ key }) => weight(key) > 0 && key !== open)
    .sort((a, b) => weight(b.key) - weight(a.key))
    .slice(0, FEW);
  const others = Map.groupBy(
    all.filter((doing) => !recent.includes(doing)),
    ({ under }) => under.ref,
  );
  return [
    { key: 'recent', label: 'Recent', rows: recent.map(({ row }) => row) },
    ...(within ? [] : [waiting(attention)]),
    ...[...others.values()].map((some) =>
      groupOf(
        some[0]!.under,
        some.map(({ row }) => ({ ...row, detail: undefined })),
      ),
    ),
  ];
}

/** With a text: what can be done by that name, what needs the person, and what each feature found */
function found(contents: PaletteContents): PaletteGroup[] {
  const { text, within, open, attention, answers, weight } = contents;
  const commands = groupOf(
    COMMANDS,
    rank(doings(contents), text, weight).map(({ row }) => row),
  );
  if (within) return [commands];
  const named = attention.map((item) => ({ key: item.key, title: item.title, label: describeAttention(item), item }));
  return [
    fewOf(commands),
    waiting(rank(named, text, () => 0).map(({ item }) => item)),
    ...openFirst(answers, ({ source }) => source.ref === open).map((answer) => fewOf(hitsOf(answer))),
  ];
}

export function paletteGroups(contents: PaletteContents): PaletteGroup[] {
  const { text, within, answers } = contents;
  const isOneSearch = within !== undefined && within.ref !== COMMANDS.ref;
  const groups = isOneSearch ? answers.map(hitsOf) : text ? found(contents) : offered(contents);
  return groups.filter(({ rows }) => rows.length > 0);
}
