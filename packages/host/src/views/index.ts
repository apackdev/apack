// The views windows are subscribed to: each request resolved to the feature's view in the registered pack and run
// on the engine as a watch (`Ears.watch`), so it runs again after every commit that could change its result.
//
// **One engine watch per distinct request, however many subscribe to it.** Requests share a watch when they name the
// same feature, view and arguments (`viewKey`), and the watch stops when the last of them unsubscribes, so ten
// windows on one page cost one read per commit. A subscriber that joins a running watch is handed its last result.
//
// **The registry is what a view's code is, and what the packs ship is read from it.** A pack registering, being replaced or
// unregistering restarts every watch: that pack's on whatever `getPackRegistration` answers now, and the others because
// any of them may list what every pack ships, which no engine tracks. One whose result stays the same delivers nothing.
// A pack that's gone, or a view it no longer declares, is delivered as an error and comes back when the pack does.
//
// **A view may be of another database** (`WatchedElsewhere`: the run history's, by `historyView`), which then watches it.
//
// **What a feature has for the whole window may be told from a system** as well as from the rows: `attention` and `underWay`
// are given where their feature's system is and what it holds, and restart whenever that changes, as well as running after
// a commit. Of one that can't say yet (`undefined`) nothing is told, so whoever subscribed keeps what it said before.
//
// Who subscribes is the caller's: the server link bus holds one subscription per `@apackdev/link` follow, so a window
// closing its link ends its own, and the test harness one per watch a spec opens.
import type { Ears } from '@apackdev/sdk/ears';
import {
  _WINDOW_VIEWS,
  viewKey,
  type PackRegistration,
  type ViewRead,
  type ViewRequest,
  type ViewUpdate,
  type WatchedElsewhere,
} from '@apackdev/sdk/framework';
import { splitRef } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/**
 * A view of what the host keeps outside the database (the settings as they apply, the stored keys, the packs), which
 * says itself when it changed.
 *
 * A change is delivered as it is made, before the call that made it returns, so a window has it ahead of the answer to
 * the ask that caused it and of everything that follows from it.
 */
interface HostView {
  (): unknown;
  /** Calls `listener` after each change; returns the unsubscribe */
  onChange(listener: () => void): () => void;
}

/** A view of `read`'s value, read again whenever `onChange` calls back */
export const hostView = (read: () => unknown, onChange: HostView['onChange']): HostView => Object.assign(() => read(), { onChange });

/** Where a feed says what it shows */
interface Shown {
  show(this: void, value: unknown): void;
  /** Why it can't show anything. It may go on to show something after it */
  fail(this: void, error: unknown): void;
}

/**
 * A view that says itself what it shows and when, and keeps what it needs to: a file that is read as it grows, say,
 * where all that was read of it is still there for the next line. It is started once for each distinct request, with
 * the request's arguments, and what starting it answers ends it.
 */
interface FeedView {
  (): unknown;
  readonly start: (args: unknown, shown: Shown) => () => void;
}

/** A view that `start` feeds, never within the call that starts it */
export const feedView = <Args>(start: (args: Args, shown: Shown) => () => void): FeedView =>
  Object.assign(() => undefined, { start: start as FeedView['start'] });

type ViewObserver = (update: ViewUpdate) => void;

/** Whether it is one that is given its feature's system (`attention` and `underWay` of `defineFeature`) */
const isGivenSystem = ({ view }: ViewRequest): boolean => _WINDOW_VIEWS.some((name) => name === view);

/** What the views read: the data, and the packs that declare them */
export interface ViewHostOptions {
  /** The data that views read, asked for at each start: a test's harness has other data after a reset */
  ears: () => Ears;
  packs: {
    getPackRegistration(packId: string): PackRegistration | null;
    onRegistrationChanged(listener: (packId: string) => void): () => void;
  };
  /** The features' systems, as the bus runs them. Left out, none of them is running */
  systems?: {
    /** Where a system is and what it holds, by its ref; nothing while it isn't running */
    read(ref: string): unknown;
    /** Calls `listener` with the systems that changed, started or stopped; returns the unsubscribe */
    subscribe(listener: (changed: readonly string[]) => void): () => void;
  };
}

/** Handle for one active view subscription, compatible with `@apackdev/link`'s `Following`. */
export interface ViewSubscription {
  /** Ends this subscription; nothing is delivered to its observer afterward. */
  stop(): void;
  /**
   * Calls `then` once the underlying watch has delivered every commit made before this call (or stopped).
   * When `soon` is true, something is blocked on the answer so the engine lifts its frame-floor gap.
   */
  caughtUp(then: () => void, soon: boolean): void;
}

export interface ViewHost {
  /**
   * Subscribes `observer` to the view `request` names: it hears the view's result, and each changed result after
   * it, until `stop()` is called. Always asynchronously, never inside the call or a write.
   */
  watch(request: ViewRequest, observer: ViewObserver): ViewSubscription;
  /** How many distinct views are running, and how many subscriptions share them */
  stats(): { views: number; subscriptions: number };
  /** Ends every subscription and stops listening to the registry */
  close(): void;
}

/** A request's running watch and everyone subscribed to it */
interface SharedView {
  request: ViewRequest;
  packId: string;
  featureId: string;
  observers: Set<ViewObserver>;
  /** What was last delivered, which a subscriber joining later is handed */
  last: ViewUpdate | undefined;
  /** Ends what `start` began */
  stop: () => void;
  /** Calls `then` once the current watch (or error microtask) has caught up to commits made before the call */
  caughtUp: (then: () => void, soon: boolean) => void;
}

export function createViewHost({ ears, packs, systems }: ViewHostOptions): ViewHost {
  const views = new Map<string, SharedView>();

  const deliver = (shared: SharedView, update: ViewUpdate) => {
    // A restart's first result, when the new code reads the same as the old did, isn't news
    if (shared.last && sameOutcome(shared.last, update)) return;
    shared.last = update;
    for (const observer of shared.observers) observer(update);
  };

  /** The view's code as the registry holds it now, or why there is none */
  const resolve = (shared: SharedView): ViewRead | string => {
    const { ref, view } = shared.request;
    const registration = packs.getPackRegistration(shared.packId);
    if (!registration) return `No view "${view}" at "${ref}": pack "${shared.packId}" isn't running`;
    const declared = registration.features?.[shared.featureId]?.views;
    if (!declared) return `No view "${view}" at "${ref}": the feature declares no \`views\``;
    const read = Object.prototype.hasOwnProperty.call(declared, view) ? declared[view] : undefined;
    if (typeof read !== 'function')
      return `No view "${view}" at "${ref}": its views are ${Object.keys(declared)
        .map((name) => `"${name}"`)
        .join(', ')}`;
    return read;
  };

  /** A view's read with what it is given: the arguments of the request, or its feature's system */
  const reading = ({ request, packId, featureId }: SharedView, view: ViewRead): (() => unknown) => {
    const read = view as (given: unknown) => unknown;
    if (!isGivenSystem(request)) return () => read(request.args);
    if (!packs.getPackRegistration(packId)?.features?.[featureId]?.system) return () => read({});
    return () => {
      const system = systems?.read(request.ref);
      // Nothing is going on in a system that isn't running, so nothing there waits for anyone or would end
      return system === undefined ? [] : read(system);
    };
  };

  const startHostView = (shared: SharedView, view: HostView) => {
    let running = true;
    let shown = false;
    const show = () => {
      if (!running) return;
      shown = true;
      deliver(shared, readHostView(view, ears().lastCommit()));
    };
    const unlisten = view.onChange(show);
    // As every view, its first result comes after the caller has returned
    queueMicrotask(() => {
      if (!shown) show();
    });
    shared.stop = () => {
      running = false;
      unlisten();
    };
    shared.caughtUp = (then) => {
      if (shown || !running) then();
      else queueMicrotask(then);
    };
  };

  const startFeed = (shared: SharedView, feed: FeedView) => {
    let running = true;
    const tell = (update: { ok: true; value: unknown } | { ok: false; error: string }) => {
      if (running) deliver(shared, { ...update, commit: ears().lastCommit() });
    };
    const end = feed.start(shared.request.args, {
      show: (value) => tell({ ok: true, value }),
      fail: (error) => tell({ ok: false, error: errorMessage(error) }),
    });
    shared.stop = () => {
      running = false;
      end();
    };
    // It follows no commit, so nobody waits for it to have read one
    shared.caughtUp = (then) => then();
  };

  const start = (shared: SharedView) => {
    const read = resolve(shared);
    if (typeof read === 'string') {
      // Delivered as a watch would deliver it, after the caller has returned
      let stopped = false;
      let delivered = false;
      queueMicrotask(() => {
        if (!stopped) {
          delivered = true;
          deliver(shared, { ok: false, error: read, commit: ears().lastCommit() });
        }
      });
      shared.stop = () => {
        stopped = true;
      };
      shared.caughtUp = (then) => {
        if (stopped || delivered) then();
        else queueMicrotask(then);
      };
      return;
    }
    if ('start' in read) {
      startFeed(shared, read as FeedView);
      return;
    }
    if ('onChange' in read) {
      startHostView(shared, read as HostView);
      return;
    }
    const isElsewhere = 'watch' in read;
    // A window orders what it is sent by the commits of the app's own database
    const at = (commit: number) => (isElsewhere ? ears().lastCommit() : commit);
    const watching = (isElsewhere ? (read as unknown as WatchedElsewhere) : ears()).watch(
      reading(shared, read),
      {
        next: (value, commit) => {
          if (value === undefined && isGivenSystem(shared.request)) return;
          deliver(shared, { ok: true, value, commit: at(commit) });
        },
        error: (error, commit) => deliver(shared, { ok: false, error: errorMessage(error), commit: at(commit) }),
      },
      { label: `${shared.request.ref} · ${shared.request.view}` },
    );
    shared.stop = () => watching.stop();
    shared.caughtUp = (then, soon) => {
      void watching.caughtUp({ soon }).then(then, then);
    };
  };

  const restart = (isStale: (shared: SharedView) => boolean) => {
    for (const shared of views.values()) {
      if (!isStale(shared)) continue;
      shared.stop();
      start(shared);
    }
  };
  const unlisten = [
    // One that names no feature is no pack's to answer
    packs.onRegistrationChanged(() => restart(({ packId }) => packId !== '')),
    systems?.subscribe((changed) => restart(({ request }) => isGivenSystem(request) && changed.includes(request.ref))),
  ];

  return {
    watch(request, observer) {
      const key = viewKey(request);
      let shared = views.get(key);
      if (!shared) {
        const parts = splitRef(request.ref);
        shared = {
          request,
          packId: parts?.packId ?? '',
          featureId: parts?.featureId ?? '',
          observers: new Set(),
          last: undefined,
          stop: () => {},
          caughtUp: (then) => then(),
        };
        views.set(key, shared);
        if (parts) start(shared);
        else {
          let delivered = false;
          const unaddressable = shared;
          queueMicrotask(() => {
            delivered = true;
            deliver(unaddressable, {
              ok: false,
              error: `"${request.ref}" doesn't name a feature: a view is asked for at "<packId>/<featureId>"`,
              commit: ears().lastCommit(),
            });
          });
          shared.caughtUp = (then) => {
            if (delivered) then();
            else queueMicrotask(then);
          };
        }
      }
      const joined = shared;
      // Its own function, so one observer subscribed twice is two subscriptions and each unsubscribe ends one
      const subscription: ViewObserver = (update) => observer(update);
      joined.observers.add(subscription);
      let active = true;
      let initialPending = false;
      const last = joined.last;
      if (last) {
        initialPending = true;
        queueMicrotask(() => {
          initialPending = false;
          if (joined.observers.has(subscription) && joined.last === last) subscription(last);
        });
      }
      return {
        stop() {
          if (!active) return;
          active = false;
          if (!joined.observers.delete(subscription) || joined.observers.size > 0) return;
          joined.stop();
          views.delete(key);
        },
        caughtUp(then, soon) {
          if (!active) {
            then();
            return;
          }
          if (initialPending) {
            joined.caughtUp(() => queueMicrotask(then), soon);
            return;
          }
          joined.caughtUp(then, soon);
        },
      };
    },
    stats: () => ({ views: views.size, subscriptions: views.values().reduce((sum, shared) => sum + shared.observers.size, 0) }),
    close() {
      for (const stop of unlisten) stop?.();
      for (const shared of views.values()) {
        shared.observers.clear();
        shared.stop();
      }
      views.clear();
    },
  };
}

function readHostView(view: HostView, commit: number): ViewUpdate {
  try {
    return { ok: true, value: view(), commit };
  } catch (error) {
    return { ok: false, error: errorMessage(error), commit };
  }
}

/**
 * Whether two updates say the same thing, whatever commit each reflects: as JSON, which is how a result crosses the
 * wire. A value JSON can't hold (a BigInt) compares as different, so it is delivered rather than lost.
 */
function sameOutcome(a: ViewUpdate, b: ViewUpdate): boolean {
  if (!a.ok || !b.ok) return !a.ok && !b.ok && a.error === b.error;
  try {
    return JSON.stringify(a.value) === JSON.stringify(b.value);
  } catch {
    return false;
  }
}
