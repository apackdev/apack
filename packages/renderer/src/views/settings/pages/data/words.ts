// What the page says of backups, of what comes back with one, and of how each thing it does ended.
import type { DataEnd, DataWork } from '@apackdev/host/fe';
import type { BackupDatabase, BackupSummary, RestoredBackup, UnknownEntityType } from '@apackdev/sdk/services';
import type { TransferResult } from '@apackdev/ui/components/TransferEnd';
import { formatCount, formatDateTime, formatSize } from '@apackdev/ui/format';

export type Job = NonNullable<DataWork['doing']>;

/** How each ended, in a line */
export const WORDS: Record<Job, { done: string; failed: string }> = {
  backup: { done: 'Backed up', failed: 'The backup failed' },
  restore: { done: 'Restored', failed: 'The backup could not be restored' },
  reset: { done: 'Everything is erased', failed: 'The app could not be reset' },
};

/** How the last one ended, as the page shows it. `said` words what came of one that went through */
export function resultOf<Result>(end: DataEnd<Result> | undefined, said?: (result: Result) => TransferResult): TransferResult | undefined {
  if (!end) return undefined;
  return 'problem' in end ? { failed: end.problem } : said?.(end.result);
}

const HELD: Record<BackupDatabase, string[]> = { lmdb: ['what you made', 'your settings'], runHistory: ['the history of flow runs'] };

const listed = (parts: readonly string[]) => new Intl.ListFormat('en').format(parts);
const held = ({ databases, hasMedia }: BackupSummary) =>
  listed([...databases.flatMap((name) => HELD[name]), ...(hasMedia ? ['your pictures and files'] : [])]);
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to know of a backup before it is restored, each as a term and what is said of it */
export function aboutBackup(backup: BackupSummary): [term: string, said: string][] {
  const { timestamp, appVersion, size } = backup;
  return [
    ['Made', `${formatDateTime(timestamp)}${appVersion ? `, by version ${appVersion}` : ''}`],
    ['Holds', sentence(held(backup))],
    ['Size', formatSize(size)],
  ];
}

/** What goes when a backup is restored, and what doesn't */
export function whatRestoringLoses(backup: BackupSummary): string {
  const stays = backup.databases.includes('runHistory') ? '' : ' The history of flow runs stays as it is, since the backup has none.';
  return `This replaces ${held(backup)}. What is newer than the backup is lost, and flows that are running are stopped.${stays} This cannot be undone.`;
}

/** What a person should know of what came back, a line each */
export function aboutRestored({ missingDatabases, unknownEntityTypes }: RestoredBackup): string[] {
  const packs = Map.groupBy(unknownEntityTypes, ({ pack }) => pack);
  const countOf = (types: readonly UnknownEntityType[]) => {
    const count = types.reduce((sum, type) => sum + type.count, 0);
    return formatCount(count, 'entry', 'entries');
  };
  return [
    ...missingDatabases.map((name) => `The backup has lost ${listed(HELD[name])}, so what you had of that stayed as it was.`),
    ...Array.from(packs, ([pack, types]) =>
      pack
        ? `The pack “${pack}” isn’t running here. What it keeps came back too (${countOf(types)}), and is there again once the pack is installed and turned on.`
        : `${countOf(types)} came back of a pack that isn’t here (${types.map(({ type }) => type).join(', ')}). They are kept, and are there again once it is installed and turned on.`,
    ),
  ];
}
