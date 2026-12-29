import type { AnyEvent, Matches } from '@apackdev/state';
import type { AskDeclaration, ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '../events/index.ts';
import type { ArrayChanges } from '../utils/change-detection.ts';
import { eventTypes } from '../events/event-types.ts';

/** What replaces all of the app's data */
export type DataReplacedBy = 'reset' | 'restore' | 'tool';

/** What the app tells every system: no contract declares these, and a system handles the ones it has a use for */
export type HostLifecycleEvents =
  /**
   * Publish what you hold now — the one event that asks for data, and the only one most systems handle.
   *
   * It follows every fact below, so a system does not wire "send my startup data" once per cause and a new
   * cause costs it nothing. Handle a fact as well only for what publishing cannot fix: work held over rows
   * that are gone, state that tracks whether a client is attached.
   */
  | { type: 'SEND_STATE' }
  /** A client connected. Most systems need only the `SEND_STATE` that follows it */
  | { type: 'CLIENT_CONNECTED' }
  /**
   * A pack was activated, reloaded or torn down while the app runs, or its content was imported: what it
   * registers (its slash commands) and the content it applied may differ. Sent once the change is complete.
   */
  | { type: 'PACK_CHANGED'; packId: string }
  /**
   * The feature's settings changed: `settings` as they now apply, and `changes` to what they list, when the store
   * tells them. The feature's surface gets it too (`FeatureSettingsUpdated`).
   */
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: unknown; changes?: ArrayChanges | null }
  /**
   * All of the data is about to be replaced: it is reset, or a backup is restored. End what writes, and begin nothing
   * until `DATA_REPLACED`, which follows in any case, also when it came to nothing.
   *
   * The app waits for the cleanup of a state that is left on this, when that returns a promise, and for `onShutdown` of
   * each pack. What was started in that state's `setup` can't write any more once its cleanup has ended.
   *
   * A tool beside the app has replaced it already when the app hears of that. Nothing can be written then, so handle this
   * without a write: a handler that needs one fails, and what it was to end goes on.
   */
  | { type: 'DATA_REPLACING' }
  /**
   * Every row the app holds was replaced, and the new world is built. `by` says what did it: a reset, after which the app
   * starts again, a backup that was restored, or a tool beside the app.
   *
   * Handling it is optional: the bus also asks every system for its startup data, so a surface's view is
   * refreshed either way. Declare it only for what re-reading cannot fix, such as what the system holds of rows that
   * are now gone.
   */
  | { type: 'DATA_REPLACED'; by: DataReplacedBy }
  /**
   * Another process committed to the database, a local tool such as `apack db exec`, and rows may have changed in any
   * way, though most are as they were. Unlike `DATA_REPLACED` it doesn't mean that what is held of rows has lost them.
   *
   * Handling it is optional, as there: the bus also asks every system for its startup data. Declare it only for what
   * re-reading cannot fix. Rows derived from others are for a projection, which is caught up before this arrives.
   */
  | { type: 'DATA_CHANGED_ELSEWHERE' };

/** Their types, as a value: one for a feature that runs no system is nobody's, and dropped without a report */
export const SYSTEM_EVENT_TYPES = eventTypes<HostLifecycleEvents>()(
  'SEND_STATE',
  'CLIENT_CONNECTED',
  'PACK_CHANGED',
  'FEATURE_SETTINGS_UPDATED',
  'DATA_REPLACING',
  'DATA_REPLACED',
  'DATA_CHANGED_ELSEWHERE',
);

/**
 * What a feature's system takes and sends, as types. A feature exports it as `Contract` from its `be/contract.ts`, where the
 * pack's `#generated` modules find it, and its machine is held to it by `SystemOf` (`@apackdev/sdk/define`):
 *
 * ```ts
 * export type Contract = {
 *   context: LogsContext
 *   incoming: IncomingLogEvents
 *   internal: LogsInternalEvents
 *   outgoing: OutgoingLogsEvents
 * }
 * ```
 *
 * `incoming`, `internal` and `context` may each be omitted.
 */
export interface SystemContract {
  context?: unknown;
  incoming?: { type: string };
  /** The asks it answers, by name */
  asks?: Record<string, AskDeclaration>;
  internal?: { type: string };
  outgoing: { type: string };
}

/** The events a contract says the system's own children send it; nobody else's to send */
type ContractInternal<C> = C extends { internal: infer Events } ? Events : never;

/**
 * Whether a backend system matches its feature's contract: `true`, or a sentence saying how they differ.
 *
 * `State<S, E, A, G>` carries its type parameters covariantly on a phantom field, so every check below is
 * bidirectional and tuple-wrapped (so `never` cannot collapse a distributive conditional):
 * - Events: the state must accept every event in `C['incoming']`, and every event it accepts beyond
 *   `C['incoming']` must be an opt-in `HostLifecycleEvents` member, a private child-report event declared in
 *   `C['internal']`, or a report declared by one of its started children (`Shape['starts']` → child
 *   `Shape['reports']`). Private self-sent events belong in `Shape['internal']`, never in `E`.
 * - Asks: the state's asks must match `NormalizeAsks<ContractAsks<C>>` in both directions.
 */
export type StateMatchesContract<T, C extends SystemContract> = Matches<
  T,
  {
    events: Extract<IncomingOnlyEventsOf<C>, AnyEvent>;
    asks: NormalizeAsks<ContractAsks<C>>;
    allow: HostLifecycleEvents | Extract<ContractInternal<C>, AnyEvent>;
  }
>;
