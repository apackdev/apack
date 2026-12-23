// The running app: what the API's process opens, what it makes over that, and how it stops. `server.ts` starts one and
// serves it; a spec starts one in a directory of its own. Importing this module starts nothing.
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ClockController } from '@apackdev/clock';
import { createAppBus, createParticipantClaims, type BackendBus } from '@apackdev/host/bus';
import { assertSourceResolution } from '@apackdev/host/build/source-resolution';
import { assertNoDatabaseWriter, openDatabaseStore, openRunHistory, storedSettings, type RunsDatabase } from '@apackdev/host/database';
import {
  APPLICATION_SYSTEM_EVENTS,
  createApplicationSystem,
  createDeveloper,
  createPacks,
  hostDeclaration,
  hostRegistration,
} from '@apackdev/host/features';
import { createPackRegistry, installShippedPacks, prepareHostDataDirs, type PackRegistry } from '@apackdev/host/packs';
import { loadAppPacks, startPacks } from '@apackdev/host/packs/runtime';
import { forwardSecretsChanges } from '@apackdev/host/secrets';
import { createHostRuntime } from '@apackdev/host/services';
import { compileSettingsCatalog, tellFeaturesTheirSettings } from '@apackdev/host/settings';
import { createViewHost, type ViewHost } from '@apackdev/host/views';
import { PACK_SNAPSHOT_FORMAT } from '@apackdev/pack-format';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { createLogger, reportError } from '@apackdev/sdk/logger';
import { answerWhileWorking, processWork } from '@apackdev/sdk/progress';
import { bindHost, type HostRuntimeServices } from '@apackdev/sdk/runtime';
import { _getLmdbPath, _getRunHistoryPath } from '@apackdev/sdk/utils';
import type { EarsDatabase, EarsEngine } from '@elmdb/ears';
import pkg from '../../../../package.json';
import { captureConsole } from '../adapters/logging.ts';
import { writeFatalError } from '../boot/errors.ts';
import { registerPowerState } from '../boot/lifecycle.ts';
import { rootEvents } from '../transport/emitter.ts';

const logger = createLogger('backend');

/** The running app: what it opened, what it made over that, and how it stops */
export interface App extends AsyncDisposable {
  readonly database: EarsDatabase;
  /** The run history's database and the engine over it */
  readonly runHistory: RunsDatabase;
  /** The engine over the app's database, with its `admin`: packs are given it without */
  readonly engine: EarsEngine;
  readonly packs: PackRegistry;
  /** The host's services over all of it: the settings, the user's keys, backups and the reset, and the rest */
  readonly services: HostRuntimeServices;
  /** The views windows follow */
  readonly views: ViewHost;
  /** What the packs' systems and commands run on */
  readonly bus: BackendBus;
  /**
   * Stops the app. The packs and their systems are told to at once. One with more to do than it can at once returns a
   * promise of its end (a system's cleanup, a pack's `onShutdown`), which is waited for while the process is doing any
   * work, and only then does what it may still need close: the views, the databases, the logs. A part that fails to stop
   * is logged, and the others stop all the same.
   */
  stop(): Promise<void>;
  /** Stops it without waiting for anything, which is all that the end of a process has time for */
  stopNow(): void;
}

/**
 * How long what is still ending may go without doing any work before the app stops without it. Less than Electron main
 * gives the process to end (`SHUTDOWN_TIMEOUT`, `packages/main/src/modules/api-server/config.ts`), so that when a pack is
 * stuck the logs say so and the databases are closed.
 */
const ENDING_IDLE_MS = 3_000;

/**
 * Names claimed by a connection rather than registered by a pack: `host/drive`, which an agent driving the app
 * takes so a system can be told to answer *it*. An instance, created here with the rest of this process's
 * resources, written by `bus.claim` and read by the bus when it addresses an outgoing message.
 */
export const appClaims = createParticipantClaims();

/** The app's version: a packaged app's is in the build manifest main names, and from source it is the checkout's */
function readAppVersion(): string {
  const manifest = process.env.APACK_APP_MANIFEST;
  return manifest ? JSON.parse(readFileSync(manifest, 'utf8')).version : pkg.version;
}

/**
 * Installs the packs the app ships, so every pack is an installed pack, and says what came of each. Ownership, shipped
 * source revision and deliberate removal decide refresh; matching bytes never grant app ownership of an existing user
 * build.
 */
async function installAppPacks(hostVersion: string, engine: EarsEngine): Promise<void> {
  const shippedDir = process.env.SHIPPED_PACKS_DIR;
  if (!shippedDir) {
    // "This app ships no packs" and "nobody told me where they are" are different answers, and installing
    // nothing looks the same either way: on a fresh data dir both give an app with no surfaces
    console.warn('[packs] SHIPPED_PACKS_DIR is not set, so no pack the app ships is installed');
    return;
  }
  const { packsDir, installedPacksFile } = resolveAppEnvironment();
  const results = await installShippedPacks(shippedDir, packsDir, {
    installedPacksFile,
    hostVersion,
    packFormat: PACK_SNAPSHOT_FORMAT,
    settingsOverrides: () => storedSettings(engine),
  });
  if (results.length === 0) console.warn(`[packs] ${shippedDir} holds no pack to install`);
  for (const result of results) {
    if (result.outcome === 'failed') console.error(`[packs] Could not install ${result.id}, which this app ships: ${result.error}`);
    else if (result.outcome === 'installed' || result.outcome === 'updated')
      console.log(`[packs] ${result.outcome === 'updated' ? 'Updated' : 'Installed'} ${result.id}, which this app ships`);
  }
}

/**
 * What the app holds once its packs are registered: the heap, and the database's size on disk. The engine reads the
 * database rather than a copy of it, so neither grows with the other; this is the reading that says so
 */
function bootReading(): string {
  const mb = (bytes: number) => `${(bytes / 2 ** 20).toFixed(1)} MB`;
  let onDisk: string;
  try {
    onDisk = mb(statSync(path.join(_getLmdbPath(), 'data.mdb')).size);
  } catch {
    onDisk = 'unknown';
  }
  return `Database ${onDisk} on disk, heap ${mb(process.memoryUsage().heapUsed)}`;
}

/** An error the bus gave up on: said in the logs, to the window, and to Electron main */
function reportBusError(error: unknown): void {
  logger.error('Backend State Error:', { error });
  reportError({ error, title: 'Something went wrong', source: 'Backend', severity: 'fatal' });
  writeFatalError(error, 'Backend');
}

/**
 * Starts the app in the data directory this process was given, in the order the pack runtime's guide explains
 * (`packages/apack-host/src/packs/runtime/CLAUDE.md`, Boot sequence). Stored settings the packs' declarations refuse
 * start the host's own features alone, for the user to repair them. A start that fails stops what it had started, and
 * throws why.
 */
export async function startApp(): Promise<App> {
  // How everything started so far stops, the last first: what runs the packs, and after it what they run on
  using opened = new DisposableStack();
  using running = new DisposableStack();
  /** The ends of the systems and packs that were told to stop */
  const packsEnding: Promise<void>[] = [];

  const couldNotStop = (part: string) => (error: unknown) => logger.error(`Stopping ${part} failed`, { error });
  const onStop = (part: string, stop: () => void, parts = opened) =>
    parts.defer(() => {
      try {
        stop();
      } catch (error) {
        couldNotStop(part)(error);
      }
    });

  onStop('the logs', captureConsole());

  const environment = resolveAppEnvironment();
  const development = environment.env === 'development';
  const version = readAppVersion();

  // Before anything opens the database: a tool replacing it (`apack db reset`, `import`) holds a lock until it's done,
  // and the start's own writes (content applied, migrations) would land in the middle of that
  assertNoDatabaseWriter(environment.userDataDir);

  // What the app's waits run on, which doesn't count the time the computer sleeps. The databases use it to the last
  const clock = new ClockController();
  onStop('the clock', () => clock.close());
  onStop(
    'following the computer to sleep',
    registerPowerState((state) => (state === 'suspended' ? clock.suspend() : clock.resume())),
  );

  // The registered packs, empty until the steps below register them, and the databases, held to what they declare
  const packs = createPackRegistry({
    nativeDeclarations: [hostDeclaration],
    installedPacksDir: () => resolveAppEnvironment().packsDir,
    appPackSourcesDir: () => process.env.SHIPPED_PACKS_DIR,
  });
  const { database, engine } = openDatabaseStore({
    path: _getLmdbPath(),
    schema: packs,
    clock: clock.clock,
    // A where that filters thousands of rows for want of an index is a developer's to fix, so only development says so
    ...(development && { warn: (message: string) => logger.warn(message) }),
  });
  onStop('the database', () => database.close());
  const runHistory = openRunHistory(_getRunHistoryPath(), { clock: clock.clock });
  onStop('the run history', () => runHistory.database.close());

  // The host's services over them, bound as the app the SDK reaches: its loggers, its sends, `services` and the engine
  const runtime = createHostRuntime({
    database,
    runHistory,
    engine,
    clock: clock.clock,
    transport: { rootEvents },
    appVersion: version,
    packs,
    countCalls: development,
  });
  onStop('the bound app', bindHost(runtime));

  // What the packs' systems and commands run on, which runs nothing until it is started below, and the views
  const bus = createAppBus(packs, { claims: appClaims, clock: clock.clock });
  bus.onError(reportBusError);
  const views = createViewHost({ ears: () => engine, packs, systems: bus });
  onStop('the views', () => views.close());

  // Packs require workspace @apackdev/* packages at runtime: from a checkout they must get source, not a stale dist
  // (main starts the API with the condition; manual boots must pass it). The packaged app runs the API on Electron's
  // runtime and ships no workspace source.
  if (!process.versions.electron) assertSourceResolution(createRequire(import.meta.url).resolve, 'The API server');

  // Before discovery: a pack an interrupted install left only as its moved-aside copy is restored,
  // and apack pack install learns which apack uses this data dir
  prepareHostDataDirs({ userDataDir: environment.userDataDir, packsDir: environment.packsDir, version });

  // API keys: every system that takes `SECRETS_CHANGED` hears of each change to them
  onStop('forwarding key changes', forwardSecretsChanges(packs));

  // Before discovery too, which finds what this installs
  await installAppPacks(version, engine);

  // The stored settings are held to the installed packs' declarations before any pack's code is loaded
  packs.refreshCatalog(environment.packsDir);
  const settingsProblems = compileSettingsCatalog(packs.settingsCatalog()).inspect(storedSettings(engine));
  const recovering = settingsProblems.length > 0;
  if (recovering) {
    console.error('[settings] Preferences require an explicit reset before normal startup:', settingsProblems);
    runtime.services.settings.enterRecovery();
    // This process stays host-only even once they are repaired: the packs start when the app does again
    packs.catalog.setSettingsAdmission(() => {
      throw new Error('Restart the app after repairing settings before changing packs.');
    });
  }

  const { views: packViews, commands } = createPacks(packs, bus);
  const developer = createDeveloper(packs);
  packs.registerPack(
    hostRegistration(
      // A window still shows what is installed while the settings are repaired, and changes none of it
      recovering
        ? { developer, packs: { views: packViews } }
        : {
            application: { machine: createApplicationSystem(packs), receives: APPLICATION_SYSTEM_EVENTS },
            developer,
            packs: { views: packViews, commands },
          },
    ),
  );
  const loaded = recovering ? [] : loadAppPacks(packs).loaded;

  console.log(`[app] apack v${version} startupId=${process.env.APACK_STARTUP_ID ?? 'unknown'}`);

  // Each pack's onShutdown, by pack id: a reload runs that pack's alone
  onStop('the packs', () => void packsEnding.push(packs.runShutdownHooks()), running);
  for (const { registration, origin } of loaded) {
    if (registration.lifecycle?.onShutdown) packs.registerShutdownHook(registration.lifecycle.onShutdown, origin.id);
  }
  logger.info(bootReading());

  // Each pack's onInit, the migrations (the app's, then each pack's own), their content, then what they derive from rows
  if (!recovering) {
    startPacks(packs);
    await runtime.catchUpProjections();
  }

  onStop('the bus', () => void packsEnding.push(bus.stop()), running);
  bus.start();
  onStop('telling features their settings', tellFeaturesTheirSettings(), running);

  // It has started, so what ends it from here on is being stopped
  const allRunning = running.move();
  const allOpened = opened.move();
  const stopNow = () => {
    allRunning.dispose();
    allOpened.dispose();
  };
  /** Waits for what was told to stop, for as long as the process does any work */
  const untilEnded = (part: string, end: Promise<unknown>) =>
    answerWhileWorking(end, { work: processWork(process.pid), what: `One of ${part}`, idleMs: ENDING_IDLE_MS }).catch(couldNotStop(part));
  let stopped: Promise<void> | undefined;
  const stop = () =>
    (stopped ??= (async () => {
      allRunning.dispose();
      await untilEnded('the packs', Promise.all(packsEnding));
      await untilEnded('the connections to terminals', runtime.leaveTerminals());
      allOpened.dispose();
    })());
  return { database, runHistory, engine, packs, services: runtime.services, views, bus, stop, stopNow, [Symbol.asyncDispose]: stop };
}
