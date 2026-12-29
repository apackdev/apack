// What every `apack db` command shares: the data dir it targets, and opening its database offline
import * as path from 'node:path';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { resolveAppEnvironment, APP_ENVS, _appDirOf, type AppEnvironment, type AppEnv } from '@apackdev/sdk/utils';
import {
  assertNoDatabaseWriter,
  findDatabaseWriter,
  findRunningApp,
  holdDatabaseWriteLock,
  openAppDatabase,
  type AppDatabase,
  type RunningApp,
} from '@apackdev/host/database';
import { isHalfRestored, undoInterruptedRestore } from '@apackdev/host/backup';
import { installedPackCatalog, packRecords } from '@apackdev/host/packs';
import { connectToolClient, type ToolClient } from '@apackdev/host/transport/tool-client';
import { inspectApiRuntimeFile } from '@apackdev/host/transport/tool-socket';
import type { Ears, QueryBuilder } from '@apackdev/sdk/ears';
import { consoleEars, type ConsoleScope } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { cliDirs } from '../../app/pack-host.ts';
import { resolveStoredProfile } from '../../app/profiles.ts';
import { defaultDataEnv } from '../../utils.ts';

/** Where a command's lines go: results on stdout, what it targets and warnings on stderr */
export interface DbIo {
  out(text: string): void;
  err(text: string): void;
}

export const processIo: DbIo = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
};

const TARGET_OPTIONS = {
  'data-dir': { type: 'string' },
  profile: { type: 'string', multiple: true },
  'schema-from': { type: 'string' },
} satisfies ParseArgsConfig['options'];

/** The options that say which data dir, for a command that reads no pack */
export const DATA_DIR_USAGE = [
  "  --data-dir <path>      A data dir, a copy of the user's for example",
  '  --profile <name>       Built-in or custom stored profile',
].join('\n');

export const TARGET_USAGE = [
  DATA_DIR_USAGE,
  '  --schema-from <path>   Packs to read entity types from, for a data dir that publishes none: a manifest,',
  '                         a pack directory, or a directory of them (an app, a checkout)',
].join('\n');

export type DbTarget = Pick<AppEnvironment, 'env' | 'userDataDir'> & {
  /** The command named this data dir (`--data-dir` or `--profile`) rather than taking the default */
  named: boolean;
  /** `--schema-from`: packs naming the entity types a data dir doesn't publish — a manifest, a pack, or a directory of packs */
  schemaFrom?: string;
};

/** Parse command options and resolve one explicit storage target, including temporary profile names. */
export function parseDbArgs<O extends NonNullable<ParseArgsConfig['options']>>(args: string[], options: O, usage: string) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: { ...TARGET_OPTIONS, ...options }, allowPositionals: true, strict: true });
  } catch (error) {
    throw new Error(`${(error as Error).message}\n\n${usage}`);
  }
  const {
    'data-dir': dataDir,
    profile: profileValues,
    'schema-from': schemaFrom,
  } = parsed.values as { 'data-dir'?: string; profile?: string[]; 'schema-from'?: string };
  if (profileValues && profileValues.length > 1) throw new Error('Specify --profile once.');
  const profile = profileValues?.[0];
  // An empty value would otherwise read as "not given" and target the default data dir
  if (dataDir !== undefined && dataDir.trim() === '') throw new Error(`--data-dir needs a path\n\n${usage}`);
  if (profile !== undefined && profile.trim() === '') throw new Error(`--profile needs a name\n\n${usage}`);
  if (schemaFrom !== undefined && schemaFrom.trim() === '') throw new Error(`--schema-from needs a path\n\n${usage}`);
  const named = [profile !== undefined && '--profile', dataDir !== undefined && '--data-dir'].filter(Boolean) as string[];
  if (named.length > 1) throw new Error(`Name one data dir, not ${named.length}: ${named.join(', ')}\n\n${usage}`);
  const env: AppEnv = APP_ENVS.find((env) => env === profile) ?? defaultDataEnv();
  // Explicit targets override inherited data paths. Only an unnamed read honors APACK_USER_DATA_DIR.
  const userDataDir =
    dataDir !== undefined ? path.resolve(dataDir) : profile !== undefined ? resolveStoredProfile(cliDirs(), profile) : undefined;
  const context = resolveAppEnvironment({ env, ...(userDataDir !== undefined && { userDataDir }) });
  const target: DbTarget = {
    env,
    userDataDir: context.userDataDir,
    named: named.length === 1,
    ...(schemaFrom !== undefined && { schemaFrom: path.resolve(schemaFrom) }),
  };
  return { values: parsed.values as typeof parsed.values & Record<keyof O, unknown>, positionals: parsed.positionals, target };
}

export const ALLOW_RUNNING_APP_OPTION = {
  'allow-running-app': { type: 'boolean', default: false },
} as const;

export const ALLOW_RUNNING_APP_USAGE =
  '  --allow-running-app    Write directly to the database files even while apack is running (unsafe: concurrent writes can stop the running app on a write conflict)';

/** The feature of a running app that runs console code */
const DEVELOPER = 'host/developer';

/** A live connection to the running app's console over the local tool socket. */
export interface RunningAppTransactions {
  execute(code: string): Promise<unknown>;
  close(): Promise<void>;
}

const clearHint = (running: RunningApp): string => (running.marker ? ` If it isn't running, delete ${running.marker} and try again.` : '');

/**
 * Connects to the running app's local tool socket to have console transaction code run by the app itself,
 * or returns `null` when no app is running on `target`. Refuses when an app is running without a local tool socket
 * (for example a production build without `APACK_TOOL_SOCKET=1`, or while the API is starting), rather than falling
 * back silently to direct file writes that can stop the running app on a write conflict.
 */
export async function connectRunningAppTransactions(target: DbTarget, io: DbIo): Promise<RunningAppTransactions | null> {
  if (!target.named) {
    throw new Error('Name the data dir to change: --profile <name> or --data-dir <path>');
  }
  const running = findRunningApp(target);
  if (!running) return null;
  assertNoDatabaseWriter(target.userDataDir);

  const appDir = _appDirOf(target.userDataDir);
  const inspected = inspectApiRuntimeFile(appDir);
  if (inspected.status !== 'live' || !inspected.record.socket || !inspected.record.token) {
    throw new Error(
      `apack is running on ${target.userDataDir} (${running.why}) and exposes no local tool socket to route this write through: `
        + `quit it first, or pass --allow-running-app to write directly (concurrent direct writes can stop the running app on a write conflict).${clearHint(running)}`,
    );
  }

  let client: ToolClient;
  try {
    const { socket, token, pid } = inspected.record;
    client = await connectToolClient({ socket, token, pid });
  } catch (error) {
    throw new Error(
      `Couldn't reach the running apack on ${target.userDataDir} (${errorMessage(error)}): `
        + `quit it first, or pass --allow-running-app to write directly (concurrent direct writes can stop the running app on a write conflict).${clearHint(running)}`,
      { cause: error },
    );
  }

  io.err(`Database: ${target.userDataDir} (via running app)`);
  return {
    execute: async (code: string) => {
      const { result } = await client.ask<{ result?: unknown }>(DEVELOPER, 'runCode', { kind: 'transaction', code });
      return result;
    },
    close: () => client.close(),
  };
}

export interface OpenOptions {
  /**
   * What the command changes. `rows` writes directly offline: it holds `db-write.lock` and refuses while an app runs
   * (preserving the single-writer-process invariant) unless `allowRunningApp` is explicitly passed. `everything`
   * replaces what others are using: it always holds `db-write.lock` and refuses while an app runs. `all-rows` holds
   * the lock so no new app starts under it and goes ahead beside a running one via the `DATA_REPLACED` replace fence.
   */
  changes: 'nothing' | 'rows' | 'all-rows' | 'everything';
  /** The command's name, for the lock a change holds */
  command: string;
  /** Explicit unsafe override allowing `changes: 'rows'` direct file writes while an app runs */
  allowRunningApp?: boolean;
}

/** The packs installed in the target's data dir, those that are turned off too, as their manifests declare them */
export function installedPacksOf({ env, userDataDir }: DbTarget) {
  const { packsDir, installedPacksFile } = resolveAppEnvironment({ env, userDataDir });
  return installedPackCatalog(packsDir, packRecords(installedPacksFile, { strict: true }));
}

/** Refuses what can't be done under the app running on the target, saying `why` it has to go first */
export const quitFirst = (target: DbTarget, running: RunningApp, why: string): Error =>
  new Error(`apack is running on ${target.userDataDir} (${running.why}): quit it first, ${why}.${clearHint(running)}`);

const HALF_RESTORED = 'Restoring a backup was cut short';
const PUTS_IT_BACK = 'Start apack on it once, which puts the data from before back.';

/** What a command that only reads says first of data that a restore was cut short in, since it can't put it back */
export function warnOfHalfRestored({ userDataDir }: DbTarget, io: DbIo): void {
  // One that a tool does now isn't cut short
  if (findDatabaseWriter(userDataDir) !== null || !isHalfRestored(userDataDir)) return;
  io.err(`Warning: ${HALF_RESTORED}, so some of what this reads is the backup's and some isn't. ${PUTS_IT_BACK}`);
}

/** Why a command that needs the data whole, and can't put it back, doesn't go ahead */
export const halfRestored = ({ userDataDir }: DbTarget): Error => new Error(`${HALF_RESTORED} in ${userDataDir}. ${PUTS_IT_BACK}`);

/** A data dir a command goes ahead on, until it is disposed of */
export interface ClaimedTarget extends Disposable {
  /** The app running there, which the command said it can go beside */
  running: RunningApp | null;
}

/**
 * Has a command go ahead on the target's data dir, after printing which one it is, or refuses. A command that changes the
 * database says which data dir it means, so the production app's data is never the one a forgotten flag hits, and holds the
 * lock that such a change takes. A read sees what an app running there has committed, and says so.
 */
export function claimTarget(target: DbTarget, { changes, command, allowRunningApp = false }: OpenOptions, io: DbIo): ClaimedTarget {
  const write = changes !== 'nothing';
  if (write && !target.named) {
    throw new Error('Name the data dir to change: --profile <name> or --data-dir <path>');
  }
  io.err(`Database: ${target.userDataDir} (offline)`);
  const directBesideApp = changes === 'rows' && allowRunningApp;
  if (directBesideApp) assertNoDatabaseWriter(target.userDataDir);
  // Taken before the running-app check, so an app that starts from here on finds it and refuses to open the database
  const holdLock = changes === 'everything' || changes === 'all-rows' || (changes === 'rows' && !allowRunningApp);
  const lock = holdLock ? holdDatabaseWriteLock(target.userDataDir, `apack db ${command}`) : null;
  try {
    const running = findRunningApp(target);
    if (running && changes === 'everything') {
      // Named only here: a refusal has to say how to get out of it, and the file is the way out when the app
      // that wrote it is gone. The warning below must not say it — there the app really is running.
      throw quitFirst(target, running, 'this command changes its database');
    }
    if (running && changes === 'rows' && !allowRunningApp) {
      const hint =
        command === 'script'
          ? 'quit it first, pass --read-only if only reading, use `apack db exec` to route a transaction through the running app, or pass --allow-running-app to write directly (concurrent direct writes can stop the running app on a write conflict).'
          : 'quit it first, or pass --allow-running-app to write directly (concurrent direct writes can stop the running app on a write conflict).';
      throw new Error(`apack is running on ${target.userDataDir} (${running.why}): ${hint}${clearHint(running)}`);
    }
    if (running && directBesideApp) {
      io.err(
        `Warning: apack is running on it (${running.why}); writing directly because --allow-running-app was passed — concurrent writes can stop the running app on a write conflict`,
      );
    }
    if (running && !write) io.err(`Warning: apack is running on it (${running.why}); this reads what it has committed, as of each query`);
    // An app that runs has put its data back as it started, or is restoring a backup now
    if (!running) {
      if (!write) warnOfHalfRestored(target, io);
      else if (directBesideApp && isHalfRestored(target.userDataDir)) throw halfRestored(target);
      else if (lock) undoInterruptedRestore(target.userDataDir, (message) => io.err(`Warning: ${message}`));
    }
    return { running, [Symbol.dispose]: () => lock?.release() };
  } catch (error) {
    lock?.release();
    throw error;
  }
}

/** Opens the target's database offline, held to what the installed packs declare, once the command may go ahead on it (`claimTarget`) */
export async function openTarget(target: DbTarget, options: OpenOptions, io: DbIo): Promise<AppDatabase> {
  const claim = claimTarget(target, options, io);
  try {
    const db = await openAppDatabase({
      env: target.env,
      userDataDir: target.userDataDir,
      readOnly: options.changes === 'nothing',
      ...(target.schemaFrom !== undefined && { schemaFrom: target.schemaFrom }),
    });
    // On stderr, before the command answers: a read against an incomplete schema answers a query that names
    // an entity type with the whole database rather than an error, so this is the one chance to say so
    if (db.schema.degraded !== undefined) io.err(`Warning: ${db.schema.degraded}`);
    for (const note of db.schema.notes) io.err(`Note: ${note}`);
    // What the schema could not tell the user, now that the data is here: which types are in it that nothing
    // declares. A read of one is fine — `consoleScope` names it — and a write goes through with no pack to check
    // it, which is the half `degraded` cannot cover, since its condition is that no pack was read at all
    const undeclared = undeclaredEntityTypes(db);
    if (undeclared.length > 0) {
      const listed = undeclared.map(([type, count]) => `${type} (${count})`).join(', ');
      io.err(`Note: no installed pack declares these entity types, which the data holds anyway: ${listed}.`);
      io.err(
        '  A query may name them here, and so may a write — but no installed pack checks what it writes, '
          + 'so name their pack with --schema-from before changing them.',
      );
    }
    const close = () => {
      try {
        db.close();
      } finally {
        claim[Symbol.dispose]();
      }
    };
    return { ...db, close, [Symbol.dispose]: close };
  } catch (error) {
    claim[Symbol.dispose]();
    throw error;
  }
}

/**
 * What a script gets unless it asks for `--admin`: rows, and not the engine, whose schema changes, loads and
 * replacements an app running on the data dir can't take. The same whether one is running, since one can start while the
 * script does. A guard against reaching for them, since a script runs as any code does.
 */
export function withoutAdmin(db: AppDatabase): AppDatabase {
  return {
    ...db,
    get engine(): never {
      throw new Error('A script uses db.engine only with --admin, which needs apack closed on the data dir');
    },
  };
}

/** The message of whatever a command threw */
const reason = (error: unknown) => errorMessage(error);

/**
 * Runs `use` with the database and closes it after whatever happens. Closing syncs what the command committed to disk,
 * so a failure there is reported — but never in place of what the command hit first.
 */
export async function withDatabase<T>(db: AppDatabase, use: () => Promise<T> | T): Promise<T> {
  let result: T;
  let failure: unknown;
  try {
    result = await use();
  } catch (error) {
    failure = error;
  }
  try {
    db.close();
  } catch (closeFailure) {
    failure =
      failure === undefined
        ? closeFailure
        : new Error(`${reason(failure)}\n  The database also failed to close: ${reason(closeFailure)}`, { cause: failure });
  }
  if (failure !== undefined) throw failure;
  return result!;
}

/** The entity types of the database that have rows, those in the trash too, each with how many, by name */
export const entityCounts = (ears: Ears): Array<[type: string, count: number]> =>
  ears
    .catalog()
    .types.map(({ name, count, trashed }): [string, number] => [name, count + trashed])
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => a.localeCompare(b));

/**
 * The rows of `type`, those in the trash too. A type that the database doesn't know yet has none: its pack was installed, and
 * no app has opened the data since
 */
export const rowsOf = (ears: Ears, type: string): QueryBuilder | undefined =>
  ears.catalog().types.some(({ name }) => name === type) ? ears.query.of(type, { includeTrashed: true }) : undefined;

/**
 * The entity types the data holds that no installed pack declares, with how many rows each has, commonest first.
 *
 * Rows outlive the pack that declared their types — uninstalling deletes a pack's directory, not its rows — so a
 * data dir can hold types its schema knows nothing about, which `InstalledSchema.degraded` says it cannot detect
 * (its condition is "no pack was read", not "the rows are accounted for"). The types are only knowable from the
 * data, which is why this is asked of the open database rather than of the schema.
 */
function undeclaredEntityTypes(db: AppDatabase): Array<[type: string, count: number]> {
  const declared = db.schema.earsNames().entities;
  return entityCounts(db.ears)
    .filter(([type]) => !Object.hasOwn(declared, type))
    .sort(([, a], [, b]) => b - a);
}

/**
 * `EARS` for console code: the app's names, the installed packs' — and those that the data turned out to have, so that a
 * type or a relation whose pack is gone can still be named in a query.
 *
 * This widens the console and not the schema: `db.schema` still means *declared*. The database takes a write that names a
 * type it knows from before, unchecked by any pack.
 */
export function consoleScope(db: AppDatabase): ConsoleScope {
  const { types, relations } = db.ears.catalog();
  const declared = db.schema.earsNames();
  return {
    EARS: consoleEars(
      {
        entities: { ...Object.fromEntries(types.map(({ name }) => [name, name])), ...declared.entities },
        relKinds: { ...Object.fromEntries(relations.map((kind) => [kind.toUpperCase(), kind])), ...declared.relKinds },
      },
      {
        hint: 'Name the pack that declares it with --schema-from, which takes a manifest, a pack, or a directory of packs.',
      },
    ),
  };
}
