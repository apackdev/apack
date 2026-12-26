// Opening an app's database: the one composition of the elmdb database and the engine, which the API's boot and tools
// (apack db) share, so both open a data dir the same way
import {
  createEarsEngine,
  type EarsAdmin,
  type EarsClock,
  type EarsDatabase,
  type EarsEngine,
  type Ears,
  type EarsWarning,
  type EngineSchema,
} from '@elmdb/ears';
import { _bindEars, _EARS_CALL_SITES } from '@apackdev/sdk/ears';
import { openDatabase as openElmdb, type DatabaseOptions } from '@elmdb/ears/database';
import { _guardBareWrites } from '@apackdev/sdk/runtime/internals';
import { _RUN_HISTORY_SCHEMA } from '@apackdev/sdk/services';
import { resolveAppEnvironment, type AppEnv } from '@apackdev/sdk/utils';
import type { _AppDataPaths } from '@apackdev/sdk/utils';
import { findAppDataPaths } from './layout.ts';
import { refuseInvalidSettings } from './settings-rule.ts';
import { engineSchemaOf, readInstalledSchema, type DatabaseSchema, type InstalledSchema } from './schema.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { createLogger } from '@apackdev/sdk/events';
import * as fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const logger = createLogger('run-history');
const databaseLogger = createLogger('database');

/**
 * Opens the elmdb database `options` name, as every open here does, saying what the open found: that a power loss or a
 * failed sync took it back to its last synced commit, the commits after it gone, and that the record of its last sync
 * named another file than the one opened. elmdb reports a restore at every open until it is acknowledged, which a
 * writable open does once it has said so; a read-only open can't, and says so each time until the app opens it to write
 */
function openDatabase(options: DatabaseOptions): EarsDatabase {
  const database = openElmdb(options);
  const { restored, notBorneOut } = database.openReport;
  if (restored) {
    const at = restored.sequence === null ? 'its last synced commit' : `its last synced commit, sequence ${restored.sequence}`;
    databaseLogger.warn(
      `The database at ${options.path} was taken back to ${at}: a power loss or a failed sync lost the commits made after it`,
    );
    // A notice that couldn't be cleared is said again at the next open, which costs less than refusing this one
    if (!options.readOnly) {
      try {
        database.acknowledgeRestore();
      } catch (error) {
        databaseLogger.warn(`The restore of ${options.path} couldn't be marked read (${errorMessage(error)}): the next open says it again`);
      }
    }
  }
  if (notBorneOut) {
    databaseLogger.warn(
      `The database at ${options.path} isn't the file its record of the last sync names, as when one database's file is copied over another's: it was opened as it is`,
    );
  }
  return database;
}

export interface DatabaseStoreOptions {
  /**
   * Told when a query does something its data will make slow (the engine's `warn`, which for an index says how a pack
   * declares it); the app passes one in development
   */
  warn?: (message: string) => void;
  /** The database directory */
  path: string;
  /** The entity types: the app's registered packs, or the installed packs' manifests */
  schema: DatabaseSchema;
  readOnly?: boolean;
  /** Clock for timestamps, watch gaps, and call timings (defaults to the engine's system clock) */
  clock?: EarsClock;
}

/** Whether `next` adds or changes any declaration beyond what has already been monotonically declared in `declared`. */
function hasNewDeclarations(declared: EngineSchema, next: EngineSchema): boolean {
  const prevTypes = declared.types ?? {};
  for (const [k, v] of Object.entries(next.types ?? {})) {
    if (!Object.hasOwn(prevTypes, k) || !isDeepStrictEqual(prevTypes[k], v)) return true;
  }
  const prevRelations = declared.relations ?? {};
  for (const [k, v] of Object.entries(next.relations ?? {})) {
    if (!Object.hasOwn(prevRelations, k) || !isDeepStrictEqual(prevRelations[k], v)) return true;
  }
  const prevRanks = declared.ranks ?? {};
  for (const [k, v] of Object.entries(next.ranks ?? {})) {
    if (!Object.hasOwn(prevRanks, k) || !isDeepStrictEqual(prevRanks[k], v)) return true;
  }
  const prevRoles = new Set(declared.roles ?? []);
  for (const role of next.roles ?? []) {
    if (!prevRoles.has(role)) return true;
  }
  return false;
}

function mergeDeclared(declared: EngineSchema, next: EngineSchema): EngineSchema {
  return {
    types: { ...declared.types, ...next.types },
    relations: { ...declared.relations, ...next.relations },
    roles: [...new Set([...(declared.roles ?? []), ...(next.roles ?? [])])],
    ranks: { ...declared.ranks, ...next.ranks },
  };
}

/**
 * The elmdb database at `path` and a new engine reading and writing it. The database keeps the schema it was last
 * held to; opened to write, it is held to what `schema` names too (`admin.declare`), and again each time those names
 * change (`onRegistrationChanged`: the app's registry, as packs register), so a declaration another pack made stays
 * while that pack registers. Nothing is installed.
 */
export function openDatabaseStore({ path, schema, readOnly, warn, clock }: DatabaseStoreOptions): {
  database: EarsDatabase;
  engine: EarsEngine;
} {
  using unwind = new DisposableStack();
  const database = openDatabase({ path, readOnly });
  unwind.defer(() => database.close());
  const engine = createEarsEngine({
    database,
    ...(clock && { clock }),
    callSites: _EARS_CALL_SITES,
    // What the engine names as a type's row rule, a pack writes as an option of its entity
    warn:
      warn
      && ((message: string, warning: EarsWarning) =>
        warn(
          warning.kind === 'unindexedWalk'
            ? `${message}, which a pack writes as \`indexed: ['${warning.field}']\` of its entity ${warning.types.join('/')}`
            : message,
        )),
  });
  if (!readOnly) {
    let declared = engineSchemaOf(schema);
    engine.admin.declare(declared);
    schema.onRegistrationChanged?.(() => {
      if (!database.isOpen) return;
      const next = engineSchemaOf(schema);
      if (!hasNewDeclarations(declared, next)) return;
      engine.admin.declare(next);
      declared = mergeDeclared(declared, next);
    });
  }
  unwind.move();
  return { database, engine };
}

/** The run history's database and the engine over it, which no `transact` on the app's engine reaches */
export interface RunsDatabase extends Disposable {
  database: EarsDatabase;
  engine: EarsEngine;
}

/** elmdb's codes for files no open of them will read: not elmdb's, in another format, or damaged */
const UNREADABLE_CODES: readonly unknown[] = ['NOT_A_DATABASE', 'WRONG_FORMAT', 'CORRUPTED'];
const isUnreadable = (error: unknown): boolean => UNREADABLE_CODES.includes((error as { code?: unknown } | undefined)?.code);

/**
 * The run history's database at `dir` (`runs`), held to the run history's schema. Opened to write, files that can't be
 * read — another format, a record store's from before, damaged — are moved aside, to `<dir>.unreadable-<time>`, and a
 * new database is started: the history is a log, so what that costs is past runs, and refusing would keep the whole app
 * from starting over it. Any other failure (a full disk, a permission, the system's lock table) says nothing about the
 * files and throws, as it does opened read-only.
 */
export function openRunHistory(dir: string, { readOnly, clock }: { readOnly?: boolean; clock?: EarsClock } = {}): RunsDatabase {
  const open = (): RunsDatabase => {
    using unwind = new DisposableStack();
    const database = openDatabase({ path: dir, readOnly, ...(!readOnly && { schema: _RUN_HISTORY_SCHEMA }) });
    unwind.defer(() => database.close());
    const engine = createEarsEngine({ database, ...(clock && { clock }), callSites: _EARS_CALL_SITES });
    unwind.move();
    return {
      database,
      engine,
      [Symbol.dispose]() {
        database.close();
      },
    };
  };
  try {
    return open();
  } catch (error) {
    if (readOnly || !fs.existsSync(dir) || !isUnreadable(error)) throw error;
    const aside = `${dir}.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.renameSync(dir, aside);
    logger.warn(`The run history at ${dir} couldn't be opened (${errorMessage(error)}): it was moved to ${aside}, and a new one started`);
    return open();
  }
}

/**
 * What `read` finds in the database at `dir`, opened to read and knowing nothing of the installed packs, or why it can't be
 * read: its files are none an open will read, or there are none. Any other failure throws
 */
export function inspectDatabase<T>(dir: string, read: (ears: Ears) => T): { found: T } | { unreadable: string } {
  try {
    const database = openDatabase({ path: dir, readOnly: true });
    try {
      return { found: read(createEarsEngine({ database })) };
    } finally {
      database.close();
    }
  } catch (error) {
    if (!isUnreadable(error) && (error as { code?: unknown }).code !== 'NO_DATABASE') throw error;
    return { unreadable: errorMessage(error) };
  }
}

/**
 * Empties the database at `dir`. One that can be read is emptied where it is, beside an app that may hold it open: opened as
 * it stands, declaring no schema, since that would change it under that app. Files that can't be read are deleted, for the
 * next start to make new ones, unless the database is `inUse`
 */
export function emptyDatabase(dir: string, { inUse }: { inUse: boolean }): void {
  try {
    const database = openDatabase({ path: dir });
    try {
      database.reset();
    } finally {
      database.close();
    }
  } catch (error) {
    if (inUse || !isUnreadable(error)) throw error;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** An app's database opened outside the app */
export interface AppDatabase extends Disposable {
  userDataDir: string;
  /** The data dir's stores */
  paths: _AppDataPaths;
  /** The installed packs' entity types and relation kinds */
  schema: InstalledSchema;
  database: EarsDatabase;
  ears: Ears;
  admin: EarsAdmin;
  /** Syncs and closes the database, putting back the engine that was installed before this one */
  close(): void;
}

export interface OpenAppDatabaseOptions {
  /** The data dir's environment (production, beta, development or test), which names its app */
  env: AppEnv;
  userDataDir: string;
  /** Opens the files without writing to them: writes through the engine throw */
  readOnly?: boolean;
  /**
   * Packs to read names from beside the installed ones (`--schema-from`), for rows whose pack is gone: a manifest, a
   * pack's folder, or a folder of packs (`readInstalledSchema`).
   */
  schemaFrom?: string;
  /** Clock for timestamps, watch gaps, and call timings (defaults to the engine's system clock) */
  clock?: EarsClock;
}

/**
 * Opens the database in `userDataDir` as the app does, held to the schema the app last declared, beside the installed
 * packs' names read from their manifests (no pack code runs), which a tool reports. The engine is bound, so `@apackdev/sdk/ears`'s
 * operations act on it until `close()`. The run history is a database of its own (`openRunHistory`).
 */
export async function openAppDatabase({
  env,
  userDataDir,
  readOnly = false,
  schemaFrom,
  clock,
}: OpenAppDatabaseOptions): Promise<AppDatabase> {
  const context = resolveAppEnvironment({ env, userDataDir });
  const paths = findAppDataPaths(userDataDir);
  const schema = readInstalledSchema(context, { schemaFrom });
  using unwind = new DisposableStack();
  // The database is held to the schema the app last declared, which a tool doesn't change: the app does as it starts
  const database = openDatabase({ path: paths.lmdb, readOnly });
  unwind.defer(() => database.close());
  if (!readOnly && database.schema === null) {
    throw new Error(
      `The database in ${userDataDir} holds no schema yet: start apack on it once, which declares its packs', then run this again.`,
    );
  }
  // A row starts as one the app creates does, so the code of its pack finds in it what it relies on
  const engine = _guardBareWrites(createEarsEngine({ database, ...(clock && { clock }), callSites: _EARS_CALL_SITES }), {
    enforced: false,
    rows: { rulesOf: schema.getRowRules, defaultsOf: schema.getRowDefaults },
  });
  if (!readOnly) engine.admin.beforeCommit(refuseInvalidSettings(engine, context));
  // Bound so the SDK's engine operations (`@apackdev/sdk/ears`) read this database until `close()`, which
  // puts back whatever was bound before rather than leaving none. `apack db`, the one caller today, has no
  // engine of its own, so it gets none back; what this is for is a caller that does — a test file, or a command
  // holding one data dir open while it reads another, where unbinding would leave the first unreachable.
  const previousEngine = _bindEars(engine);
  unwind.defer(() => _bindEars(previousEngine));

  const owned = unwind.move();
  const close = () => owned.dispose();
  return {
    userDataDir,
    paths,
    schema,
    database,
    ears: engine,
    admin: engine.admin,
    close,
    [Symbol.dispose]: close,
  };
}
