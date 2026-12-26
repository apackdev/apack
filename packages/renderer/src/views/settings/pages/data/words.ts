// What the page says of backups, of what comes back with one, and of how each thing it does ended.
import type { DataEnd, DataWork } from '@apackdev/host/fe';
import type { BackupDatabase, BackupSummary, RestoredBackup, UnknownEntityType } from '@apackdev/sdk/services';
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

const HELD: Record<BackupDatabase, string[]> = { database: ['your content', 'your settings'], runHistory: ['your flow run history'] };

const listed = (parts: readonly string[]) => new Intl.ListFormat('en').format(parts);
const held = ({ databases, hasMedia }: BackupSummary) =>
  listed([...databases.flatMap((name) => HELD[name]), ...(hasMedia ? ['your images and files'] : [])]);
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to know of a backup before it is restored, each as a term and what is said of it */
export function aboutBackup(backup: BackupSummary): [term: string, said: string][] {
  const { timestamp, appVersion, size } = backup;
  return [
    ['Created', `${formatDateTime(timestamp)}${appVersion ? `, with apack ${appVersion}` : ''}`],
    ['Contents', sentence(held(backup))],
    ['Size', formatSize(size)],
  ];
}

/** What goes when a backup is restored, and what doesn't */
export function whatRestoringLoses(backup: BackupSummary): string {
  const stays = backup.databases.includes('runHistory') ? '' : " Your flow run history is kept, because the backup doesn't include any.";
  return `This replaces ${held(backup)}. Anything newer than the backup is lost, and running flows are stopped.${stays} This can't be undone.`;
}

/** What a person should know of what came back, a line each */
export function aboutRestored({ missingDatabases, unknownEntityTypes }: RestoredBackup): string[] {
  const packs = Map.groupBy(unknownEntityTypes, ({ pack }) => pack);
  const countOf = (types: readonly UnknownEntityType[]) => {
    const count = types.reduce((sum, type) => sum + type.count, 0);
    return formatCount(count, 'entry', 'entries');
  };
  return [
    ...missingDatabases.map((name) => `The backup is missing ${listed(HELD[name])}, so the current data was kept.`),
    ...Array.from(packs, ([pack, types]) =>
      pack
        ? `The pack “${pack}” isn't running. Its data was restored too (${countOf(types)}) and will be available once the pack is installed and turned on.`
        : `The backup also contains ${countOf(types)} from a pack that isn't installed (${types.map(({ type }) => type).join(', ')}). The data was restored too and will be available once that pack is installed and turned on.`,
    ),
  ];
}
