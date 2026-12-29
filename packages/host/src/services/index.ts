import { AsyncLocalStorage } from 'node:async_hooks';
import { compileSettingsCatalog } from '../features/settings/validation.ts';
// The host's implementations of the services packs reach through `services` (contracts in @apackdev/sdk/services),
// and the one place the app's HostRuntime is assembled.
import { secretRedaction } from '../secrets/redaction.ts';
// oxlint-disable-next-line apack/reserved -- this is `createHostRuntime`
import { _installProjections, type HostRuntime, type RootEvents } from '@apackdev/sdk/runtime';
import { isEarsError, type EarsClock, type OpenEars } from '@apackdev/sdk/ears';
import type { AppSettings } from '@apackdev/sdk';
import type { PackRegistry } from '../packs/registry.ts';
import type { StopPack } from '../packs/runtime/start.ts';
import { createAppData } from './app-data.ts';
import { createOnboarding } from './onboarding.ts';
import { HOST } from '../refs.ts';
import { createLogger } from '@apackdev/sdk/events';
import {
  connectTerminalView,
  createTerminalService,
  holdTerminalSessions,
  type TerminalViewConnection,
  type TerminalViewWindow,
  type Theme,
} from './terminal.ts';

/** The app's own process holds every terminal session open; see the function's own note for why it is here */
export { connectTerminalView, holdTerminalSessions, type TerminalViewConnection, type TerminalViewWindow };
import { beforeSettingsCommit } from '../database/settings-row.ts';
import { createSettingsStore } from '../features/settings/be/store.ts';

import { inference } from './inference.ts';
import { secrets } from './secrets.ts';
import { createRunHistory } from './run-history.ts';

const logger = createLogger('host-runtime');

/**
 * How long a refresh after another process's commit waits for more: a script's every unit wakes the app, and each refresh
 * has every system publish. CPU profile of the built app, 2026-11-05, load about 40: 10 ms per refresh at 1 note, 148 ms
 * at 11,000.
 */
const ELSEWHERE_REFRESH_MS = 250;

/** What a runtime waits on that was given no clock */
const TIMERS: Pick<EarsClock, 'after'> = {
  after(ms, run) {
    // oxlint-disable-next-line apack/injected-clock -- this is what stands in for one
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return () => clearTimeout(timer);
  },
};

export interface HostRuntimeOptions {
  /** The app's data: packs get it without the engine, which the services have */
  data: OpenEars;
  /**
   * The run history, a database of its own, which appData backs up and resets with the app's: the app's own
   * (`openRunHistory`), or a test's in a temporary directory (`_openTestRunHistory()`)
   */
  runHistory: OpenEars;
  /** The app's event bus */
  transport: { rootEvents: RootEvents };
  /** The app's registered packs (`createPackRegistry()`): packs read them through the SDK, the services reset them and apply their content */
  packs: PackRegistry;
  /** Stops a pack where its systems run: one that can't go on once the app's data was reset or replaced */
  stopPack: StopPack;
  /** Has the packs end what they are doing where they run, before the app's data is reset or replaced (`BackendBus.endWork`) */
  endWork: () => Promise<void>;
  appVersion: string;
  /** Whether the runtime offers counting its engines' calls (`HostRuntime.diagnostics`): a development app's choice */
  countCalls?: boolean;
  /** Host-owned clock driving host timers such as the cross-process refresh debounce (defaults to `setTimeout`). */
  clock?: Pick<EarsClock, 'after'>;
  /** The theme the computer is set to, asked each time a terminal's program starts (defaults to dark, as the app does) */
  machineTheme?: () => Theme;
}

export function createHostRuntime({
  transport,
  appVersion,
  data,
  runHistory,
  packs,
  stopPack,
  endWork,
  countCalls,
  clock = TIMERS,
  machineTheme = () => 'dark',
}: HostRuntimeOptions): HostRuntime & {
  /** Brings the engine's projections up to what changed since each last read: at boot, once the packs have started */
  catchUpProjections(): Promise<void>;
  /**
   * Leaves every terminal broker this runtime reached, and stops serving its targets' sockets. A broker
   * with no owner ends when its last client leaves, so this is what lets one a runtime started go while
   * the process that started it lives on — a spec's worker, which runs the next file. A process that ends
   * has left them by ending.
   */
  leaveTerminals(): Promise<void>;
} {
  const { engine, ears } = data;
  // In the running app every row is written in a unit: a step of a machine, a command, or a `transact` of its own
  ears.requireUnits(true);
  const settings = createSettingsStore({
    ears: () => ears,
    catalog: packs.settingsCatalog,
    onCatalogChanged: packs.onCatalogChanged,
  });
  const terminal = createTerminalService({
    clock,
    theme() {
      const { appearance } = settings.get<AppSettings>({ kind: 'app' });
      return appearance === 'system' ? machineTheme() : appearance;
    },
  });
  // Before the projections, so that none derives anything from settings that are refused
  beforeSettingsCommit(engine, settings.assertValidStoredRow);
  // What the app does by itself is part of nothing that a pack runs, whose write may be what it was asked for by: that is
  // ended before the data is replaced, and writes no more
  const apart = AsyncLocalStorage.snapshot();
  const projections = _installProjections({ ...data, apart });
  packs.catalog.setSettingsAdmission((candidate) => compileSettingsCatalog(candidate).validate(settings.getOverrides()));
  const runHistoryService = createRunHistory(runHistory.ears);
  // The service replaces the data; naming what the app is told about it belongs here, with the wiring
  const { replacedElsewhere, ...appData } = createAppData({
    data,
    history: { service: runHistoryService, engine: runHistory.engine },
    registry: packs,
    settings,
    stopPack,
    endWork,
    projections,
    onReplaced: (by) => transport.rootEvents.emitSystemSend({ to: HOST.bus, event: { type: 'DATA_REPLACED', by } }),
  });
  let cancelRefresh: (() => void) | undefined;
  /** Runs once a burst of commits from elsewhere has passed. Nothing waits on this timer to catch what it throws, and an uncaught error ends the process */
  const refreshAfterBurst = () => {
    if (cancelRefresh) return;
    const run = () => {
      cancelRefresh = undefined;
      try {
        // Either database: a tool resets the run history first, and may stop before the app's
        if (engine.admin.replacedElsewhere() !== undefined || runHistory.engine.admin.replacedElsewhere() !== undefined) {
          void replacedElsewhere().catch((error: unknown) => {
            // Its writes stay refused: the next one refused, a pack changing or another wake tries again
            logger.error('Starting over after another process replaced the data failed:', error as Error);
          });
          return;
        }
      } catch (error) {
        // The app has stopped since
        if (isEarsError(error) && error.code === 'CLOSED') return;
        logger.error('Asking whether another process replaced the data failed:', error as Error);
      }
      try {
        settings.adoptStored();
      } catch (error) {
        logger.error('Reviewing the stored settings after a commit from another process failed:', error as Error);
      }
      let changed = true;
      try {
        changed = engine.admin.changedElsewhere();
      } catch (error) {
        logger.error('Refreshing after a commit from another process failed:', error as Error);
      }
      // The run history is a database of its own, which a tool may write without the app's: its watches run again from
      // what it answers
      try {
        runHistory.engine.admin.changedElsewhere();
      } catch (error) {
        logger.error('Refreshing the run history after a commit from another process failed:', error as Error);
      }
      // Whatever the answer, since each projection reads from its own cursor
      void projections.catchUp();
      if (changed) transport.rootEvents.emitSystemSend({ to: HOST.bus, event: { type: 'DATA_CHANGED_ELSEWHERE' } });
    };
    try {
      cancelRefresh = clock.after(ELSEWHERE_REFRESH_MS, () => apart(run));
    } catch (error) {
      // Late filesystem notification after host shutdown closed the clock
      if (error instanceof Error && error.name === 'ClockClosedError') return;
      throw error;
    }
  };
  for (const hearing of [engine, runHistory.engine]) {
    try {
      hearing.admin.onFoundElsewhere(refreshAfterBurst);
    } catch (error) {
      logger.warn('This app will hear of commits from other processes only at its own next commit:', error as Error);
    }
  }
  // A pack changing may have waited out a start-over refused while it ran, and its projections may have missed commits
  packs.onRegistrationChanged(refreshAfterBurst);
  return {
    catchUpProjections: projections.catchUp,
    leaveTerminals: () => terminal.shutdown(),
    transport,
    ears,
    packs,
    appVersion,
    redaction: secretRedaction,
    ...(countCalls && {
      diagnostics: {
        calls: {
          start() {
            ears.calls.start();
            runHistory.ears.calls.start();
          },
          report: () => ({ app: ears.calls.report(), runHistory: runHistory.ears.calls.report() }),
          stop: () => ({ app: ears.calls.stop(), runHistory: runHistory.ears.calls.stop() }),
        },
      },
    }),
    services: {
      onboarding: createOnboarding(ears),
      appData,
      runHistory: runHistoryService,
      inference,
      secrets,
      terminal,
      // All owners use the accepted declaration catalog.
      settings,
    },
  };
}
