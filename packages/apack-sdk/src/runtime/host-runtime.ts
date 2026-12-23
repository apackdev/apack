// The one port between the SDK and the app it runs in: the resources a running app owns, bound once per
// process. Behaviour over them (sends, logging, error reports, `services`) is SDK code.
import type { CallReport, Ears } from '@elmdb/ears';
import { _bindEars } from '../ears/index.ts';
import { setSecretValueMatcher } from '../utils/redact.ts';
import type { RootEvents } from './root-events.ts';
import type { AppDataService } from '../services/app-data.ts';
import type { OnboardingService } from '../services/onboarding.ts';
import type { RunHistory } from '../services/run-history.ts';
import type { InferenceService } from '../services/inference.ts';
import type { SecretsAdmin } from '../services/secrets.ts';
import type { TerminalService } from '../services/terminal.ts';
import type { SettingsAdmin } from '../services/settings.ts';
import type { PackRegistryView } from './packs-view.ts';
import { _setBackendHostPort } from './backend-port.ts';

/** The app's EARS engine as a program is handed it: its operations, without `admin` (`createEarsEngine` from `@elmdb/ears`) */
export type { Ears } from '@elmdb/ears';

/** What the app implements and packs call through `services` */
export interface HostRuntimeServices {
  /** Reset, back up and restore the app's stored data */
  appData: AppDataService;
  /** Completion of the app's onboarding */
  onboarding: OnboardingService;
  /** Flow runs, recorded while they run and kept after */
  runHistory: RunHistory;
  /** Model calls with the user's provider keys */
  inference: InferenceService;
  /** The user's API keys, as metadata, and each pack's own secrets through the service bound to it */
  secrets: SecretsAdmin;
  /** Terminal sessions, which the broker owns rather than this process */
  terminal: TerminalService;
  /** The app's settings: the one row, its defaults and its one writer */
  settings: SettingsAdmin;
}

/**
 * What log redaction asks whether a run of characters is one of the key values this process has used.
 * The host owns the values (its secrets store records each one it encrypts or decrypts) and binds
 * this; the SDK only reads it, so nothing can install its own and decide what counts as a secret.
 */
export interface SecretRedaction {
  matchesSecret(text: string, from: number, to: number): boolean;
}

/** What each of the app's databases was asked while counting ran: the app's data, and the run history */
export interface HostCallReports {
  app: CallReport;
  runHistory: CallReport;
}

/**
 * Counting the calls the app's engines make to their databases (`EarsAdmin.calls`, one count per engine): started,
 * then read while it runs or stopped
 */
export interface HostCallCounting {
  start(): void;
  report(): HostCallReports;
  stop(): HostCallReports;
}

/** What a development app offers for measuring its own work; no other runtime has it */
export interface HostDiagnostics {
  calls: HostCallCounting;
}

/** The running app, as the SDK reaches it in a backend process */
export interface HostRuntime {
  /** The app's event bus */
  transport: { rootEvents: RootEvents };
  /** The app's engine, without `admin`: binding makes it the one `@apackdev/sdk/ears`'s operations act on */
  ears: Ears;
  /** The registered packs, read-only: their services and everything else they registered */
  packs: PackRegistryView;
  /** The running app's version (`getAppVersion()`) */
  appVersion: string;
  /** The services packs call that the app implements */
  services: HostRuntimeServices;
  /** What redaction masks in logs; absent in a runtime with no secrets of its own (tests, tooling) */
  redaction?: SecretRedaction;
  /** Measuring the app's own work; a development app's only */
  diagnostics?: HostDiagnostics;
}

let bound: HostRuntime | undefined;
/** Whether the bound app has stopped, so that the next one takes its place */
let released = false;
let generation = 0;

/** @internal A successful bind or unbind starts a distinct host lifetime, even with the same object. */
export const _boundHostGeneration = (): number => generation;

/**
 * Binds the running app, and its engine as the one engine operations act on (`_bindEars`); one at a time in a process.
 * What it returns is called when the app has stopped, and lets another be bound.
 *
 * **A stopped app stays bound until then**, for the work that outlasts it: a system's or a command's that doesn't heed
 * its signal, a timer, the end of a child process. What that still reports, logs or sends reaches the stopped app, where
 * nobody listens, and its closed database refuses what it writes. With nothing bound, reporting an error would itself
 * throw, and hide the error it was about.
 */
export function bindHost(runtime: HostRuntime): () => void {
  if (bound && !released) throw new Error('A host is already bound in this process, where one app runs at a time');
  bound = runtime;
  released = false;
  const lifetime = ++generation;
  _setBackendHostPort({
    get transport() {
      return runtime.transport;
    },
    get packs() {
      return runtime.packs;
    },
    get runHistory() {
      return runtime.services?.runHistory;
    },
  });
  _bindEars(runtime.ears);
  setSecretValueMatcher(runtime.redaction && ((text, from, to) => runtime.redaction!.matchesSecret(text, from, to)));
  return () => {
    if (generation === lifetime) released = true;
  };
}

/** @internal Forgets the bound app and uninstalls its engine, as if none had been bound */
export function unbindHost(): void {
  bound = undefined;
  released = false;
  generation++;
  _setBackendHostPort(undefined);
  _bindEars(undefined);
  setSecretValueMatcher(undefined);
}

/** @internal Whether an app is bound */
export function _isHostBound(): boolean {
  return bound !== undefined;
}

/** @internal The bound app; throws, naming bindHost, when none is */
export function boundHost(): HostRuntime {
  if (!bound) {
    throw new Error(
      'No host is bound: the app binds one at boot with bindHost(runtime) from @apackdev/sdk/runtime, and unit tests with startTestRuntime() from @apackdev/sdk/testing',
    );
  }
  return bound;
}
