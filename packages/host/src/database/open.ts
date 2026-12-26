// Opening the app's databases: the one way that the start of the app and the tools beside it (`apack db`) share, so both
// open a data dir the same.
import * as fs from 'node:fs';
import { createEarsEngine, type EarsEngine, type Schema } from '@elmdb/ears';
import { openDatabase, type DatabaseOptions } from '@elmdb/ears/database';
import { _bindEars, type Ears, type EarsClock, type OpenEars } from '@apackdev/sdk/ears';
import { createLogger } from '@apackdev/sdk/events';
import { _createEars, _engineSchema, _factsOf } from '@apackdev/sdk/runtime/internals';
import { _RUN_HISTORY_RULES } from '@apackdev/sdk/services';
import { _appDataPaths, resolveAppEnvironment, type AppEnv, type _AppDataPaths } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { findAppDataPaths } from './layout.ts';
import { holdToRules, readInstalledSchema, type DataSchema, type InstalledSchema } from './schema.ts';
import { beforeSettingsCommit, storedSettings } from './settings-row.ts';
import { refuseInvalidSettings } from './settings-rule.ts';
import { sayOfWalk } from './walks.ts';

const logger = createLogger('database');

/** One of the app's databases, open: the engine over it, the data in it, and closing it */
export interface OpenStore extends OpenEars, Disposable {
  /** Closes it, once: closing it again does nothing */
  close(): void;
}

interface EngineOptions {
  path: string;
  schema?: Schema;
  readOnly?: boolean;
  clock?: EarsClock;
  warn?: (message: string) => void;
}

/** The engine over the database at `path`, which says so when a crash had cut the last write short */
function openEngine({ path, schema, readOnly = false, clock, warn }: EngineOptions): EarsEngine {
  const options: DatabaseOptions = { path, readOnly, ...(schema && { schema }) };
  const engine = createEarsEngine({
    database: openDatabase(options),
    ...(clock && { clock }),
    // What a change of schema has to index is indexed a little at a time, between the app's own work
    ...(!readOnly && { autoMaintain: {} }),
    ...(warn && { warn: { unindexedWalk: (walk) => sayOfWalk(walk, warn) } }),
  });
  const { restored } = engine.admin.openReport;
  if (restored)
    logger.warn(`The database at ${path} is as commit ${restored.sequence} left it: a crash cut the write after that one short`);
  return engine;
}

function asStore(data: OpenEars): OpenStore {
  const close = () => data.engine.admin.close();
  return { ...data, close, [Symbol.dispose]: close };
}

export interface DatabaseStoreOptions {
  /** The database's folder */
  path: string;
  /** What its data is made of: the registered packs', or those of the installed packs' manifests */
  schema: DataSchema;
  readOnly?: boolean;
  /** Told of a query that reads many rows for want of an index, and what a pack declares to have one; the app passes one in development */
  warn?: (message: string) => void;
  /** What rows are stamped by, and what the engine waits on (the system's when there is none) */
  clock?: EarsClock;
}

/**
 * The database at `path`. Opened to write, it is held to what `schema` says of its data (`holdToRules`), again each time
 * that is about to change
 */
export function openDatabaseStore({ path, schema, readOnly, warn, clock }: DatabaseStoreOptions): OpenStore {
  using unwind = new DisposableStack();
  const engine = openEngine({ path, ...(readOnly && { readOnly }), ...(warn && { warn }), ...(clock && { clock }) });
  const stopHolding = readOnly ? undefined : schema.holdData?.(() => holdToRules(engine, schema.dataRules()));
  const close = () => {
    stopHolding?.();
    engine.admin.close();
  };
  unwind.defer(close);
  if (!readOnly) holdToRules(engine, schema.dataRules());
  const ears = _createEars({ engine, rows: schema.rowFacts, ...(clock && { clock }) });
  unwind.move();
  return { engine, ears, close, [Symbol.dispose]: close };
}

/** The codes of files that no open will read: they are no database, or one in another format, or damaged */
const UNREADABLE_CODES: readonly unknown[] = ['NOT_A_DATABASE', 'WRONG_FORMAT', 'CORRUPTED'];
const codeOf = (error: unknown): unknown => (error as { code?: unknown } | undefined)?.code;
const isUnreadable = (error: unknown): boolean => UNREADABLE_CODES.includes(codeOf(error));

/**
 * The run history at `dir`, a database of its own that no `transact` on the app's reaches. Opened to write, files that can't
 * be read are moved aside, to `<dir>.unreadable-<time>`, and a new database is started: the history is a log, so what that
 * costs is past runs, and refusing would keep the whole app from starting over it. Any other failure (a full disk, a
 * permission) says nothing about the files and throws, as it does opened read-only.
 */
export function openRunHistory(dir: string, { readOnly, clock }: { readOnly?: boolean; clock?: EarsClock } = {}): OpenStore {
  const open = (): OpenStore => {
    const engine = openEngine({
      path: dir,
      ...(readOnly ? { readOnly } : { schema: _engineSchema(_RUN_HISTORY_RULES) }),
      ...(clock && { clock }),
    });
    return asStore({ engine, ears: _createEars({ engine, rows: _factsOf(_RUN_HISTORY_RULES), ...(clock && { clock }) }) });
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

/** What `read` finds in the database at `dir`, opened to read and knowing nothing of the installed packs */
export function readDatabase<T>(dir: string, read: (ears: Ears) => T): T {
  const engine = openEngine({ path: dir, readOnly: true });
  try {
    return read(_createEars({ engine, rows: _factsOf({ entities: {}, relations: {} }) }));
  } finally {
    engine.admin.close();
  }
}

/** `readDatabase`, or why it can't be read: its files are none that an open will read, or there are none. Any other failure throws */
export function inspectDatabase<T>(dir: string, read: (ears: Ears) => T): { found: T } | { unreadable: string } {
  try {
    return { found: readDatabase(dir, read) };
  } catch (error) {
    if (!isUnreadable(error) && codeOf(error) !== 'NO_DATABASE') throw error;
    return { unreadable: errorMessage(error) };
  }
}

/** What the person chose in `userDataDir`, read beside whatever has it open. Nothing is locked, so whoever acts on it holds a lock of its own */
export function readSettingsOverrides(userDataDir: string): unknown {
  const { database } = _appDataPaths(userDataDir);
  return fs.existsSync(database) ? readDatabase(database, storedSettings) : {};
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
      database.clear();
    } finally {
      database.close();
    }
  } catch (error) {
    if (inUse || !isUnreadable(error)) throw error;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** An app's database opened outside the app. Closing it puts back the data that was bound before it */
export interface AppDatabase extends OpenStore {
  userDataDir: string;
  /** The data dir's stores */
  paths: _AppDataPaths;
  /** The installed packs' entity types and relation kinds */
  schema: InstalledSchema;
}

export interface OpenAppDatabaseOptions {
  /** The data dir's environment (production, beta, development or test), which names its app */
  env: AppEnv;
  userDataDir: string;
  /** Opens the files without writing to them: each write throws */
  readOnly?: boolean;
  /**
   * Packs to read names from beside the installed ones (`--schema-from`), for rows whose pack is gone: a manifest, a
   * pack's folder, or a folder of packs (`readInstalledSchema`).
   */
  schemaFrom?: string;
  /** What rows are stamped by, and what the engine waits on (the system's when there is none) */
  clock?: EarsClock;
}

/**
 * Opens the database in `userDataDir` as the app does, beside the installed packs' names read from their manifests, which
 * a tool reports. No pack code runs, and the database stays held to what the app last held it to. Its data is bound, so
 * that `@apackdev/sdk/ears` acts on it until `close()`. The run history is a database of its own (`openRunHistory`).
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
  const engine = openEngine({ path: paths.database, readOnly, ...(clock && { clock }) });
  unwind.defer(() => engine.admin.close());
  if (!readOnly && Object.keys(engine.admin.getSchema().types ?? {}).length === 0) {
    throw new Error(
      `The database in ${userDataDir} holds no schema yet: start apack on it once, which declares its packs', then run this again.`,
    );
  }
  // A row starts as one the app creates does, so the code of its pack finds in it what it relies on
  const ears = _createEars({ engine, rows: schema.rowFacts, ...(clock && { clock }) });
  if (!readOnly) beforeSettingsCommit(engine, refuseInvalidSettings(ears, context));
  // What was bound before is put back, for a caller that has data of its own: a test, or a command that reads one data
  // dir while it holds another
  const before = _bindEars(ears);
  unwind.defer(() => _bindEars(before));

  const owned = unwind.move();
  const close = () => owned.dispose();
  return { userDataDir, paths, schema, engine, ears, close, [Symbol.dispose]: close };
}
