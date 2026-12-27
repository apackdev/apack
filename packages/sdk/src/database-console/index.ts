/**
 * The runners of code that is written against the app's database. It is the body of a function that returns its
 * result; a query sees the read helpers, a transaction the read and write helpers, all acting on the data this process
 * has bound. The console of the app's Developer page and `apack db query`/`exec` run theirs with them, so the same
 * code means the same thing in both.
 *
 * @packageDocumentation
 */
import { boundHost, type HostCallReports, type HostDiagnostics } from '../runtime/host-runtime.ts';
import type { EarsNames } from '../runtime/packs-view.ts';
import {
  catalog,
  destroy,
  restore,
  transact,
  trash,
  untypedCreate,
  untypedGet,
  untypedGetField,
  untypedLink,
  untypedQuery,
  untypedUnlink,
  untypedUnlinkAll,
  untypedUpdate,
  untypedUpsert,
} from '../ears/index.ts';
import { createLogger } from '../logger/logger.ts';
import { errorMessage } from '../utils/shared.ts';

const logger = createLogger('database-console');

/** The running app's diagnostics, refusing in an app without them */
function diagnostics(): HostDiagnostics {
  const held = boundHost().diagnostics;
  if (!held) throw new Error("engineCalls counts a development app's calls to its databases, and this app is not one");
  return held;
}

/**
 * Counting the running app's calls to its databases — reads, writes outside a unit and units, with their time and
 * the code that made each — to measure what a stretch of its work costs: `start()`, then `report()` or `stop()`,
 * each answering the app's database and the run history's. A development app's only; nothing it does writes data
 */
export const engineCalls = {
  start: (): void => diagnostics().calls.start(),
  report: (): HostCallReports => diagnostics().calls.report(),
  stop: (): HostCallReports => diagnostics().calls.stop(),
};

const readHelpers = {
  query: untypedQuery,
  get: untypedGet,
  getField: untypedGetField,
  catalog,
  engineCalls,
};

const writeHelpers = {
  create: untypedCreate,
  upsert: untypedUpsert,
  update: untypedUpdate,
  trash,
  restore,
  destroy,
  link: untypedLink,
  unlink: untypedUnlink,
  unlinkAll: untypedUnlinkAll,
};

/** What query code sees besides `EARS`. Nothing here may write: a query is run without asking whoever it is run for */
export const READ_HELPER_NAMES: readonly string[] = Object.keys(readHelpers);

/** The helpers only a transaction sees: a query naming one fails with "<name> is not defined" */
export const WRITE_HELPER_NAMES: readonly string[] = Object.keys(writeHelpers);

/** The entity types and relation kinds of the data that console code runs on, by their names: `EARS.Entity.Document` */
export interface ConsoleEars {
  readonly Entity: Readonly<Record<string, string>>;
  readonly RelKind: Readonly<Record<string, string>>;
}

/** What console code sees besides the helpers */
export interface ConsoleScope {
  EARS: ConsoleEars;
}

/** A probe, not a name: `await`, `JSON.stringify` and a console's inspection all ask for these by name */
function isProbe(property: string): boolean {
  return property === 'then' || property === 'toJSON' || property === 'inspect' || property === 'constructor';
}

/**
 * A name the database cannot account for is an error, not a number.
 *
 * A namespace that read `undefined` for a name nothing declares would pass that on as though it were a type.
 * The database refuses `query.of(undefined)` too, but only as an unknown type with no name in it; the namespace is the
 * one layer that knows which name was asked for, so it is where the error can name it, list what is known and
 * carry the caller's `hint` (the CLI's `--schema-from`).
 *
 * It is a `Proxy` rather than a getter per name because the names are data: what is declared comes from the
 * installed packs. The traps are what legitimate code does with the object — `db script` is handed it raw
 * (`packages/tools/src/commands/db/script.ts`), so enumerating, spreading and `JSON.stringify` all have to work,
 * and a symbol or a `then`/`toJSON` probe has to read as absent rather than throw, or awaiting a result that
 * carries one would.
 */
function accountedFor<T extends object>(what: string, names: T, hint?: string): T {
  return new Proxy(names, {
    get(target, property, receiver) {
      if (typeof property === 'symbol' || property in target) return Reflect.get(target, property, receiver);
      if (isProbe(property)) return undefined;
      throw new Error(
        `"${property}" is not ${what} this database can account for.\n`
          + `  Known: ${Object.keys(target).sort().join(', ')}`
          + (hint === undefined ? '' : `\n  ${hint}`),
      );
    },
    // Asking whether a name is there is a question, not a use of it, so it answers rather than throwing
    has: (target, property) => property in target,
  });
}

/**
 * `EARS` for console code: the entity types and relation kinds that `names` declares, as `EARS.Entity.Document` and
 * `EARS.RelKind.CONTAINS`. Console code queries the whole database, so it names every installed pack's, not only those of the pack running it.
 *
 * `hint` is how a caller says what would supply the missing names — the CLI's `--schema-from`, for a data dir
 * whose rows outlived their pack. The app's console has no such answer and passes none, which is why this is
 * the caller's sentence and not a string written here.
 */
export function consoleEars(names: EarsNames, { hint }: { hint?: string } = {}): ConsoleEars {
  return {
    Entity: accountedFor('an entity type', names.entities, hint),
    RelKind: accountedFor('a relation kind', names.relKinds, hint),
  };
}

/** `EARS` for console code in a running app: every registered pack's, from the app's registry */
export function installedEars(): ConsoleEars {
  return consoleEars(boundHost().packs.earsNames());
}

/** Console code as a function of nothing, over the helpers it's given; a plain function, so `await` doesn't parse */
function compileCode(code: string, scope: ConsoleScope, helpers: Record<string, unknown>): () => unknown {
  // Blank code is nothing to run, not code that returns nothing: whitespace alone would otherwise build a function
  // body and answer `undefined`, which reads as a query that found nothing
  if (typeof code !== 'string' || code.trim() === '') throw new Error('No code to run');
  const names = ['EARS', ...Object.keys(helpers)];
  const body = new Function(...names, code);
  return () => body(scope.EARS, ...Object.values(helpers));
}

/** Runs query code with the read helpers; its error's message is the code's */
export async function runQueryCode(code: string, scope: ConsoleScope): Promise<unknown> {
  try {
    return await compileCode(code, scope, readHelpers)();
  } catch (error) {
    throw new Error(errorMessage(error), { cause: error });
  }
}

/**
 * The write helpers for one run of transaction code, closed by `close()` as its unit ends. Code the run left behind, a
 * timer or the rest of an async function, may still call them. Such a call writes nothing, answers `undefined` and logs
 * an error rather than throwing: nothing is left to catch it by then, and in the app an uncaught error ends the API
 * process (`packages/server/src/boot/errors.ts`).
 */
function closableWriteHelpers(): { helpers: Record<string, unknown>; close: () => void } {
  let open = true;
  const closing =
    (name: string, helper: (...args: never[]) => unknown) =>
    (...args: never[]): unknown => {
      if (open) return helper(...args);
      logger.error(
        `${name} ran after its transaction ended, so it wrote nothing: only what transaction code does before it returns is in the transaction`,
      );
      return undefined;
    };
  return {
    helpers: Object.fromEntries(Object.entries(writeHelpers).map(([name, helper]) => [name, closing(name, helper)])),
    close: () => {
      open = false;
    },
  };
}

/**
 * Runs transaction code with the read and write helpers as one unit (`transact`): code that throws part way keeps
 * none of its writes, and its error's message starts "Transaction failed:". The code is synchronous: `await` doesn't
 * parse, and a returned promise is refused, since an await would split the unit. The write helpers close as the unit
 * ends, so code that runs later writes nothing (`closableWriteHelpers`).
 */
export async function runTransactionCode(code: string, scope: ConsoleScope): Promise<unknown> {
  const { helpers, close } = closableWriteHelpers();
  let returnedPromise = false;
  try {
    const body = compileCode(code, scope, { ...readHelpers, ...helpers });
    return transact(() => {
      const result = body();
      returnedPromise = result !== null && typeof result === 'object' && typeof (result as { then?: unknown }).then === 'function';
      return result;
    });
  } catch (error) {
    if (returnedPromise) {
      throw new Error(
        'Transaction failed: transaction code must be synchronous, and this returned a promise.\n'
          + '  Nothing it wrote was kept: a transaction is undone as a whole, and what runs after it writes nothing.',
      );
    }
    throw new Error(`Transaction failed: ${errorMessage(error)}\n  Nothing it wrote was kept: a transaction is undone as a whole.`, {
      cause: error,
    });
  } finally {
    close();
  }
}
