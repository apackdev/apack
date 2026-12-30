// apack db import | reset | clear-settings: commands that replace or delete data, and only list what they would
// change unless given --force
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createSettingsBackupValidator } from '@apackdev/host/settings';
import { databaseBackupStore, importDatabase, isHalfRestored, readBackup, type BackupLog } from '@apackdev/host/backup';
import { emptyDatabase, findAppDataPaths, inspectDatabase, openRunHistory } from '@apackdev/host/database';
import { createSecretsStore } from '@apackdev/host/secrets';
import { errorMessage, providerLabels } from '@apackdev/sdk/utils/pure';
import {
  claimTarget,
  DATA_DIR_USAGE,
  entityCounts,
  installedPacksOf,
  openTarget,
  parseDbArgs,
  quitFirst,
  rowsOf,
  TARGET_USAGE,
  withDatabase,
  type DbIo,
} from './target.ts';

const FORCE = { force: { type: 'boolean', default: false } } as const;
const RESET_OPTIONS = { ...FORCE, 'keep-keys': { type: 'boolean', default: false } } as const;
const IMPORT_OPTIONS = { ...FORCE, 'skip-unknown': { type: 'boolean', default: false } } as const;
const FORCE_USAGE = '  --force                Make the change (without it, the command only lists it)';

const DRY_RUN = 'Dry run: nothing was changed. Run again with --force to make the change.';

/** The backup's progress lines as command output: on stderr, where everything that isn't the result goes */
const backupLog = (io: DbIo): BackupLog => ({
  info: (message) => io.err(message),
  warn: (message, detail) => io.err(`Warning: ${message}${detail ? `: ${Object.values(detail).flat().join(', ')}` : ''}`),
});

const countLines = (counts: ReadonlyArray<[type: string, count: number]>): string[] =>
  counts.length > 0 ? counts.map(([type, count]) => `  ${type}: ${count}`) : ['  (no entities)'];

/**
 * The stored keys by provider and label, never their values, so what a reset deletes is named: a key is entered
 * again from the provider's own account, and the label says which account it was. Or why the store can't be read
 */
function inspectKeys(secrets: ReturnType<typeof secretsStoreAt>): { found: string[] } | { unreadable: string } {
  try {
    const lines = secrets
      .list()
      .map(({ provider, label, selected }) => `  ${providerLabels[provider]} — ${label}${selected ? ' (selected)' : ''}`);
    return { found: lines.sort() };
  } catch (error) {
    return { unreadable: errorMessage(error) };
  }
}

/** The store of the API keys in `secretsFile`, which a reset deletes; listing them needs no data key */
function secretsStoreAt(secretsFile: string) {
  const refuse = () => {
    throw new Error('apack db never reads a key value');
  };
  const vault = () => ({ backend: 'none', protection: 'unprotected' as const, get: refuse, set: refuse, delete: refuse });
  return createSecretsStore({ filePath: secretsFile, osVault: vault, fileVault: vault });
}

// ── reset ────────────────────────────────────────────────────────────────

export const RESET_USAGE = [
  'Usage: apack db reset [--force] [options]',
  '',
  "Deletes all of the app's data, as Reset apack in Settings → Your data does: the database, the run history, the pictures",
  "and files, what was typed and isn't saved, and the stored API keys, which no backup holds: each is entered again in",
  'Settings → Providers.',
  'apack creates its default data again on its next start, and shows onboarding. A running apack does that as soon as it hears.',
  "The packs stay, and aren't read: data that this apack or its packs can't read is deleted too.",
  '',
  'Options:',
  FORCE_USAGE,
  '  --keep-keys            Leave the stored API keys where they are, and delete only the data',
  DATA_DIR_USAGE,
].join('\n');

export async function dbReset(args: string[], io: DbIo): Promise<void> {
  const { values, positionals, target } = parseDbArgs(args, RESET_OPTIONS, RESET_USAGE);
  if (positionals.length > 0) throw new Error(`Unexpected argument ${positionals[0]}\n\n${RESET_USAGE}`);
  const force = values.force as boolean;
  const keepKeys = values['keep-keys'] as boolean;

  using claim = claimTarget(target, { changes: force ? 'all-rows' : 'nothing', command: 'reset' }, io);
  const inUse = claim.running !== null;
  const paths = findAppDataPaths(target.userDataDir);
  const secrets = secretsStoreAt(paths.secretsFile);
  // The databases as they are, not as the installed packs declare them: a pack that can't be read is a reason to reset
  const data = inspectDatabase(paths.database, entityCounts);
  const history = fs.existsSync(paths.runHistory) ? inspectDatabase(paths.runHistory, () => undefined) : undefined;
  const keys = inspectKeys(secrets);

  // Before anything is deleted: files that can't be read go as a whole, which no app may have open
  const broken = 'unreadable' in data ? paths.database : history && 'unreadable' in history ? paths.runHistory : undefined;
  if (force && claim.running && broken) throw quitFirst(target, claim.running, `since ${broken} can't be read and has to be deleted`);

  if (force && claim.running && isHalfRestored(target.userDataDir)) {
    throw quitFirst(target, claim.running, 'since it is restoring a backup, or has to put your data back as it starts');
  }

  const deleting = force ? 'Deleting' : 'Would delete';
  const sayUnreadable = (found: object | undefined) => {
    if (found && 'unreadable' in found) io.out(`  (can't be read: ${found.unreadable})`);
  };
  io.out(`${deleting} the database (${paths.database}):`);
  if ('found' in data) countLines(data.found).forEach((line) => io.out(line));
  sayUnreadable(data);
  if (history) io.out(`${deleting} the run history (${paths.runHistory})`);
  sayUnreadable(history);
  if (fs.existsSync(paths.media)) io.out(`${deleting} the pictures and files (${paths.media})`);
  if (fs.existsSync(paths.drafts)) io.out(`${deleting} what was typed and isn't saved (${paths.drafts})`);
  const howMany = 'found' in keys ? `${keys.found.length} stored API key(s)` : 'the stored API keys';
  // Named, because no backup holds them: the provider and the account's label are what it takes to enter one again
  io.out(keepKeys ? `Keeping ${howMany} (--keep-keys)` : `${deleting} ${howMany}, which no backup holds:`);
  if ('found' in keys && !keepKeys) keys.found.forEach((line) => io.out(line));
  sayUnreadable(keys);
  if (!force) {
    io.out(`\n${DRY_RUN}`);
    return;
  }

  for (const folder of [paths.media, paths.drafts]) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  if (history) emptyDatabase(paths.runHistory, { inUse });
  if (!keepKeys) secrets.clearAll();
  // The app's own database goes last: emptying that is what a running app hears
  emptyDatabase(paths.database, { inUse });
  io.out(
    inUse ? '\nReset. The running apack starts over with its default data.' : '\nReset. apack creates its default data on its next start.',
  );
}

// ── clear-settings ───────────────────────────────────────────────────────

const SETTINGS_ENTITY = 'Settings';

export const CLEAR_SETTINGS_USAGE = [
  'Usage: apack db clear-settings [--force] [options]',
  '',
  'Destroys every Settings row; apack recreates the default settings on its next start.',
  '',
  'Options:',
  FORCE_USAGE,
  TARGET_USAGE,
].join('\n');

/** The top-level keys of what a Settings row stores: what the person changed from the defaults */
const keysOf = (data: unknown): string[] => (data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data) : []);

export async function dbClearSettings(args: string[], io: DbIo): Promise<void> {
  const { values, positionals, target } = parseDbArgs(args, FORCE, CLEAR_SETTINGS_USAGE);
  if (positionals.length > 0) throw new Error(`Unexpected argument ${positionals[0]}\n\n${CLEAR_SETTINGS_USAGE}`);
  const force = values.force as boolean;

  // Without --force nothing is destroyed, so the database opens read-only
  const db = await openTarget(target, { changes: force ? 'everything' : 'nothing', command: 'clear-settings' }, io);
  const done = await withDatabase(db, () => {
    const rows = rowsOf(db.ears, SETTINGS_ENTITY)?.all() ?? [];
    if (rows.length === 0) {
      io.out('No Settings rows: nothing to destroy.');
      return null;
    }
    io.out(`${force ? 'Destroying' : 'Would destroy'} ${rows.length} Settings row(s):`);
    for (const row of rows) {
      io.out(`  ${row.id}  stored keys: ${keysOf(row.data).join(', ') || '(none)'}`);
    }
    if (!force) {
      io.out(`\n${DRY_RUN}`);
      return null;
    }
    db.ears.transact(() => {
      for (const { id } of rows) db.ears.destroy(id);
    });
    return `\nDestroyed ${rows.length} Settings row(s). apack recreates the defaults on its next start.`;
  });
  if (done) io.out(done);
}

// ── import ───────────────────────────────────────────────────────────────

export const IMPORT_USAGE = [
  'Usage: apack db import <backup-dir> [--force] [options]',
  '',
  'Replaces the database (and media) with a backup made in Settings → Your data or with `apack db backup`, after',
  "checking the backup opens. A backup from a newer apack, holding stores this one doesn't have, is refused unless you",
  'say to leave those out.',
  '',
  'Options:',
  FORCE_USAGE,
  "  --skip-unknown         Import a newer apack's backup without the stores this one doesn't have",
  TARGET_USAGE,
].join('\n');

export async function dbImport(args: string[], io: DbIo): Promise<void> {
  const { values, positionals, target } = parseDbArgs(args, IMPORT_OPTIONS, IMPORT_USAGE);
  if (positionals.length !== 1) throw new Error(`Name one backup directory\n\n${IMPORT_USAGE}`);
  const backupDir = path.resolve(positionals[0]);
  const force = values.force as boolean;

  // Without --force nothing is replaced, so the database opens read-only
  const db = await openTarget(target, { changes: force ? 'everything' : 'nothing', command: 'import' }, io);
  const done = await withDatabase(db, async () => {
    // The backup is checked before anything changes
    const validate = createSettingsBackupValidator(installedPacksOf(target).settings());
    const backup = readBackup(backupDir, { entityTypes: Object.keys(db.schema.earsNames().entities), validate });
    const skipUnknown = values['skip-unknown'] as boolean;
    if (backup.unknownDatabases.length > 0 && !skipUnknown) {
      throw new Error(
        `The backup also holds ${backup.unknownDatabases.join(', ')}, which this apack doesn't have: it was made by a newer `
          + 'one, and importing it would replace your data with an incomplete copy. Run again with --skip-unknown to import it without those.',
      );
    }
    io.out(`Backup: ${backupDir}`);
    if (backup.timestamp)
      io.out(`  made ${new Date(backup.timestamp).toISOString()}${backup.appVersion ? ` by apack ${backup.appVersion}` : ''}`);
    io.out(`  holds: ${backup.parts.join(', ')}`);
    if (backup.unknownDatabases.length > 0) io.out(`  leaving out ${backup.unknownDatabases.join(', ')}, which this apack doesn't have`);
    if (backup.missing.length > 0)
      io.out(`  was made with ${backup.missing.join(', ')}, which it has no more, so what is here of that stays`);
    // A pack that was installed when the backup was made and isn't now: its rows come back, unread until it is
    if (backup.unknownEntityTypes.length > 0) {
      const rows = backup.unknownEntityTypes.map(({ type, count, pack }) => `${count} ${type}${pack ? ` (of "${pack}")` : ''}`);
      io.out(`  holds ${rows.join(', ')} that no installed pack declares; they stay, unread, until that pack is installed again`);
    }
    countLines(backup.counts).forEach((line) => io.out(line));
    io.out(`${force ? 'Replacing' : 'Would replace'} the current database, which holds:`);
    countLines(entityCounts(db.ears)).forEach((line) => io.out(line));
    if (backup.parts.includes('media')) io.out(`${force ? 'Replacing' : 'Would replace'} ${db.paths.media}`);
    if (!force) {
      io.out(`\n${DRY_RUN}`);
      return null;
    }
    // Its progress lines go to stderr with everything else that isn't the result, so `apack db import > file` holds
    // only what the command was asked for
    using runHistory = openRunHistory(db.paths.runHistory);
    await importDatabase(
      { database: databaseBackupStore(db.engine), runHistory: databaseBackupStore(runHistory.engine) },
      backupDir,
      db.paths.media,
      { skipUnknownDatabases: skipUnknown, log: backupLog(io), validate },
    );
    return '\nImported.';
  });
  if (done) io.out(done);
}
