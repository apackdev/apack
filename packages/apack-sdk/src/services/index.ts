import { createSends, type untypedBroadcast, type untypedSendToWindow, type untypedTell } from '../events/index.ts';
import { resolveRegistered } from '../ids/refs.ts';
import { createLogger, type Logger } from '../logger/logger.ts';
import { boundHost } from '../runtime/host-runtime.ts';
import { services, type AppServices } from './app-services.ts';
import type { AppDataService } from './app-data.ts';
import type { _HOST_SERVICE_NAMES } from './names.ts';
import type { SettingsAdmin } from './settings.ts';

export { _packSettings, services, type AppServices } from './app-services.ts';
export { _HOST_SERVICE_NAMES } from './names.ts';
export { historyView } from './history-view.ts';
export type { AppDataService, BackupDatabase, BackupSummary, RestoredBackup, UnknownEntityType } from './app-data.ts';
export type { OnboardingService } from './onboarding.ts';
export { AppDataBusyError, BackupExistsError, UnknownBackupDatabasesError } from './app-data.ts';
export {
  _createRunHistory,
  _RUN_HISTORY_SCHEMA,
  type RunHistory,
  type RunPage,
  type RunStatus,
  type RunTree,
  type RunNode,
  type RunNodeBase,
  type FlowRunNode,
  type StepRunNode,
  type RunNodeId,
  type RunNodeStart,
  type RunNodePatch,
} from './run-history.ts';
export {
  _createInferenceService,
  type _InferenceModels,
  type InferenceService,
  type OutputSchema,
  type OutputSpec,
  type _ResolveModel,
  type ToolSpec,
} from './inference.ts';
export type {
  TerminalService,
  TerminalSession,
  TerminalListeners,
  TerminalEvent,
  TerminalFacts,
  TerminalSignal,
  TerminalSignalScope,
  TerminalColor,
  TerminalColors,
  TerminalCellSize,
  TerminalCursorStyle,
  TerminalCursorBlink,
  TerminalCommand,
  TerminalSessionSummary,
  TerminalRewind,
  TerminalTarget,
  CommandOutcome,
  ProgramStatusRecord,
} from './terminal.ts';
export { commandSucceeded } from './terminal.ts';
export type { SettingsChange, SettingsService, SettingsAdmin } from './settings.ts';
export type {
  OwnSecrets,
  SecretMetadata,
  SecretProvider,
  SecretsAdmin,
  SecretsProtection,
  SecretsSnapshot,
  SecretsStatus,
  UserSecrets,
} from './secrets.ts';
export { _secretRules, _secretProviderLabel, _toSecretMetadata } from './secrets-rules.ts';
export type { ModelId, ProviderName } from './models.ts';
export { embedPending, embedSearchText, type EmbedPendingResult } from './embeddings.ts';

/**
 * The entity type a short code belongs to, from the prefixes the bound app's registered packs declare:
 * `THR-41` → `Thread`, undefined for a code that isn't `<prefix>-<n>` or whose prefix no registered type numbers
 * with. For a code whose type isn't known — one a user typed, or one found in text — the entity is then the typed
 * query: `untypedQuery(type).where('shortCode', code).first()`.
 */
export const entityTypeOfShortCode = (code: string): string | undefined => boundHost().packs.entityTypeOfShortCode(code);

/**
 * How a pack finds the bundles of its workers, which its build puts beside the backend's. `#generated/workers.ts` is
 * this, with the names `pack.ts` gives them.
 */
export const packWorkers =
  <Name extends string>(packId: string) =>
  (name: Name): string =>
    boundHost().packs.workerFile(packId, name);

/** What every script is given as `services`, beside what the features of the packs provide */
export interface HostServices extends AppServices {
  readonly logger: Logger;
  /**
   * Sends to surfaces and systems, each named `<packId>/<featureId>`, one of the script's own pack included; `tell` also
   * takes a role. A script is a row that a user edits, exports and copies into another pack, where a bare name would
   * quietly mean that pack's feature, or none.
   */
  readonly emitter: {
    readonly broadcast: typeof untypedBroadcast;
    /** To that surface in one window, by the connection the script was given in what it was run with */
    readonly sendToWindow: typeof untypedSendToWindow;
    readonly tell: typeof untypedTell;
  };
}

const _hostServiceNamesMatch: Exclude<(typeof _HOST_SERVICE_NAMES)[number], keyof HostServices> extends never
  ? Exclude<keyof HostServices, (typeof _HOST_SERVICE_NAMES)[number]> extends never
    ? true
    : never
  : never = true;
void _hostServiceNamesMatch;

/** A script names every feature by its ref, its own pack's included, and the ref must be a registered one */
const actionRef = (kind: 'system' | 'surface', name: string, registered: readonly string[]) =>
  resolveRegistered(kind, name, { registered, form: `actions name a ${kind} "<packId>/<featureId>"` });

/** Who a script's sends say they are. Both are labels: nothing routes or refuses on either */
export interface ActionSender {
  /** The pack whose code is running the script */
  from: string;
  /** The running script, as `action:<label>`: what names its logger too, so a dropped send and its log lines share a word */
  via: string;
}

/** The sends of `HostServices`, which say who makes them. Without a `sender` they say nothing of it */
export function createActionEmitter(sender?: ActionSender): HostServices['emitter'] {
  const sends = createSends({ by: sender && `${sender.from} (${sender.via})` });
  return {
    broadcast: (name, event) => sends.broadcast(actionRef('surface', name, boundHost().packs.surfaceIds()), event),
    sendToWindow: (client, name, event) => sends.sendToWindow(client, actionRef('surface', name, boundHost().packs.surfaceIds()), event),
    tell: (to, event) => sends.tell(typeof to === 'string' ? actionRef('system', to, boundHost().packs.systemIds()) : to, event),
  };
}

/** @internal Host administration over the shared SDK instance, including the published test harness. */
export function _settingsAdmin(): SettingsAdmin {
  return boundHost().services.settings;
}

/** @internal What the app does with all of its data at once, which its own settings alone offer */
export function _appData(): AppDataService {
  return boundHost().services.appData;
}

/**
 * What one run of a script calls as `services`: the app's, each feature's own by the name the feature gives it, and a
 * logger and sends that say which script it is (`via`) and which pack ran it (`from`).
 */
export function scriptServices(sender: ActionSender): Readonly<Record<string, unknown>> {
  const { packs, services: app } = boundHost();
  return {
    ...services,
    // A script has no `#generated/settings` to keep a secret with, so it has its pack's own here
    secrets: { ...services.secrets, own: app.secrets.forPack(sender.from) },
    logger: createLogger(sender.via),
    emitter: createActionEmitter(sender),
    // Last, so that a test can stand in for any of these. No feature can: the registry refuses a service named as the app's
    ...packs.getRegisteredServices(),
  };
}
