// What the page says of backups, of what comes back with one, and of how each thing it does ended.
import type { DataEnd, DataWork } from '@apackdev/host/fe';
import type { BackupPart, BackupSummary, RestoredBackup, UnknownEntityType } from '@apackdev/sdk/services';
import type { TransferResult } from '@apackdev/ui/components/TransferEnd';
import { formatCount, formatDateTime, formatSize } from '@apackdev/ui/format';

export type Job = NonNullable<DataWork['doing']>;

/** How each ended, in a line */
export const WORDS: Record<Job, { done: string; failed: string }> = {
  backup: { done: 'Backed up', failed: "Couldn't back up" },
  restore: { done: 'Restored', failed: "Couldn't restore the backup" },
  reset: { done: 'Everything was erased', failed: "Couldn't reset apack" },
};

/** How the last one ended, as the page shows it. `said` words what came of one that went through */
export function resultOf<Result>(end: DataEnd<Result> | undefined, said?: (result: Result) => TransferResult): TransferResult | undefined {
  if (!end) return undefined;
  return 'problem' in end ? { failed: end.problem } : said?.(end.result);
}

const HELD: Record<BackupPart, string[]> = {
  database: ['your content', 'your settings'],
  runHistory: ['your flow run history'],
  media: ['your images and files'],
};
const PARTS = Object.keys(HELD) as BackupPart[];

const listed = (names: readonly string[]) => new Intl.ListFormat('en').format(names);
const named = (parts: readonly BackupPart[]) => listed(parts.flatMap((part) => HELD[part]));
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to know of a backup before it is restored, each as a term and what is said of it */
export function aboutBackup(backup: BackupSummary): [term: string, said: string][] {
  const { timestamp, appVersion, parts, missing, size } = backup;
  return [
    ...(timestamp === undefined
      ? []
      : [['Created', `${formatDateTime(timestamp)}${appVersion ? `, with apack ${appVersion}` : ''}`] as [string, string]]),
    ['Contents', sentence(named(parts))],
    ...(missing.length ? [['Missing', `${sentence(named(missing))}, which this backup once had`] as [string, string]] : []),
    ['Size', formatSize(size)],
  ];
}

/** What goes when a backup is restored, and what doesn't */
export function whatRestoringLoses({ parts, unknownDatabases }: BackupSummary): string {
  const others = PARTS.filter((part) => !parts.includes(part));
  return [
    `This replaces ${named(parts)}.`,
    'Anything newer than the backup is lost, and running flows, scripts and agents are stopped.',
    ...(others.length ? [`The backup doesn't include ${named(others)}, so that stays as it is.`] : []),
    ...(unknownDatabases.length
      ? [`It was made by a newer version of apack and also contains ${listed(unknownDatabases)}, which this version can't restore.`]
      : []),
    "This can't be undone.",
  ].join(' ');
}

/** What a person should know of what came back, a line each */
export function aboutRestored({ missing, unknownEntityTypes }: RestoredBackup): string[] {
  const packs = Map.groupBy(unknownEntityTypes, ({ pack }) => pack);
  const countOf = (types: readonly UnknownEntityType[]) => {
    const count = types.reduce((sum, type) => sum + type.count, 0);
    return formatCount(count, 'entry', 'entries');
  };
  return [
    ...missing.map((part) => `The backup is missing ${listed(HELD[part])}, so the current data was kept.`),
    ...Array.from(packs, ([pack, types]) =>
      pack
        ? `The pack “${pack}” isn't running. Its data was restored too (${countOf(types)}) and will be available once the pack is installed and turned on.`
        : `The backup also contains ${countOf(types)} from a pack that isn't installed (${types.map(({ type }) => type).join(', ')}). The data was restored too and will be available once that pack is installed and turned on.`,
    ),
  ];
}
