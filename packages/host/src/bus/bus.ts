// The backend bus: one `@apackdev/state` `System` runs what every pack has as a system, and what reaches the features from
// outside it (what is told and asked, the facts about the app, a pack that starts or stops) is handled one at a time, in
// the order it came. How the parts of the app talk is in `@apackdev/sdk/events`.
//
// **The line is the bus's own, in front of the kernel's**, since not everything it orders is a step of a machine. What a
// command says goes out once its write unit has committed, and what a handler told or sent before it answered arrives
// before the answer: so what is sent while something is handled waits until that is done, and an answer waits behind it.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  system,
  type Asks,
  type Clock,
  type Defect,
  type Handle,
  type PortOutcome,
  type Shape,
  type State,
  type StepLog,
  type System,
  type Transact,
} from '@apackdev/state';
import { _serveClient, type Message, reportError } from '@apackdev/sdk/events';
import { isState, type DataReplacedBy, type PackSystemLogic } from '@apackdev/sdk/framework';
import { HOST_PACK_ID, splitRef } from '@apackdev/sdk/define';
import { _registerWritingWork } from '@apackdev/sdk/ears';
import type { PackRegistry } from '../packs/registry.ts';
import { HOST } from '../refs.ts';
import { createAnnouncer } from './announce.ts';
import { createCleanups } from './cleanups.ts';
import { createCommandRunner } from './commands.ts';
import { createRouter } from './routing.ts';

type StateEvent = Message['event'];

const defaultClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

/**
 * A message in for a system (INCOMING) or out for a surface (OUTGOING). `client` is the one connection it came on or goes
 * to: absent, the backend sent it, or it goes to every connection
 */
export type BusEvent = { type: 'INCOMING'; message: Message; client?: string } | { type: 'OUTGOING'; message: Message; client?: string };

/** Restarts a pack's systems: stops each running one, then starts those still registered */
export type ReloadPackEvent = { type: 'RELOAD_PACK'; packId: string; systemIds: string[] };
/** Stops a pack's systems. `afterStop` is called once what they said as they stopped has been handled */
export type TeardownPackEvent = { type: 'TEARDOWN_PACK'; systemIds: string[]; packId?: string; afterStop?: () => void };
export type ActivatePackEvent = { type: 'ACTIVATE_PACK'; packId: string; systemIds: string[] };
/** A client loaded a pack's frontend after connecting: its systems send their startup data */
export type PackClientConnectedEvent = { type: 'PACK_CLIENT_CONNECTED'; packId: string };
/**
 * A pack was activated, reloaded or torn down while the app runs, or its content was imported: what it
 * registers (its slash commands) and the content it applied may differ, so every running system can refresh
 * what it reads. Raised once the change is complete. Boot raises nothing: the systems start after it.
 */
export type PackChangedEvent = { type: 'PACK_CHANGED'; packId: string };
/** Raised once every row the app holds has been replaced and the new world is built (`services.appData`) */
export type DataReplacedEvent = { type: 'DATA_REPLACED'; by: DataReplacedBy };
/** Raised when a local tool says it committed to the app's database from its own process */
export type DataChangedElsewhereEvent = { type: 'DATA_CHANGED_ELSEWHERE' };

export type BackendEvents =
  | BusEvent
  | { type: 'CLIENT_CONNECTED' }
  | ReloadPackEvent
  | TeardownPackEvent
  | ActivatePackEvent
  | PackClientConnectedEvent
  | PackChangedEvent
  | DataReplacedEvent
  | DataChangedElsewhereEvent;

/** Committed snapshot value of a running `@apackdev/state` backend system. */
export interface StateSystemValue {
  readonly at?: string;
  readonly data: Record<string, unknown>;
  readonly pending?: Record<string, unknown>;
}

/** Handle to one running backend system inside a `BackendBus`. */
export interface RunningSystemRef {
  readonly ref: string;
  readonly handle: Handle<unknown, never, Asks>;
  /** Current committed `@apackdev/state` value (`{ at?, data, pending? }`). */
  read(): StateSystemValue | undefined;
  /** Sends an event to this running system, in its turn. */
  send(event: StateEvent): void;
}

/** Running status of the backend bus. */
export type BusStatus = 'stopped' | 'awaitingClient' | 'clientSeen';

/** One ask of a feature: of its command of that name, or else of its running system */
export interface BusAsk {
  readonly to: string;
  readonly name: string;
  readonly args: unknown;
  /** The connection that asks; absent when the backend does */
  readonly client?: string;
  /** Hears what is said before the answer */
  readonly onProgress: (update: unknown) => void;
  /** Hears how it ended, once, unless whoever asked had left by then */
  readonly onDone: (outcome: PortOutcome) => void;
}

/** The running backend bus hosting all registered `@apackdev/state` systems. */
export interface BackendBus {
  /** The single shared `@apackdev/state` `System` running all backend systems. */
  readonly system: System;
  /** Current lifecycle status: `'stopped'`, `'awaitingClient'`, or `'clientSeen'`. */
  readonly status: BusStatus;
  /** Starts listening for events and starts all registered backend systems. Returns `this` for chaining. */
  start(): this;
  /**
   * Stops listening and stops all running backend systems, at once. What it returns settles when their cleanups have
   * ended, those of systems that were stopped earlier too: a cleanup that returned a promise, when that settles.
   */
  stop(): Promise<void>;
  /**
   * Has the packs end what they are doing, since all of the data is about to be replaced: their systems are told so
   * (`DATA_REPLACING`), and their commands are stopped. Until the `DATA_REPLACED` that follows, whatever is asked of a pack
   * is refused. What it returns settles when the cleanups that began with that have ended.
   */
  endWork(): Promise<void>;
  /** Handles an event in its turn: at once, unless something is being handled. */
  send(event: BackendEvents): void;
  /** Asks a feature, in its turn; what it returns is called when whoever asked has left, and stops what is answering. */
  ask(request: BusAsk): () => void;
  /** Returns the running system reference for `id`, or `undefined` if not currently running. */
  getSystem(id: string): RunningSystemRef | undefined;
  /** Reads the committed `@apackdev/state` value for a running system, or `undefined`. */
  read(id: string): StateSystemValue | undefined;
  /** Calls `listener` after each step with the systems that changed, started or stopped in it; returns the unsubscribe. */
  subscribe(listener: (changed: readonly string[]) => void): () => void;
  /** Subscribes to unhandled fatal errors on the bus; returns an unsubscribe function. */
  onError(listener: (error: unknown) => void): () => void;
}

export interface BusOptions {
  /** The registered packs whose systems the bus runs */
  registry: Pick<
    PackRegistry,
    | 'getRegisteredSystems'
    | 'getRegisteredPackSystemIds'
    | 'surfaceIds'
    | 'getEventValidationMap'
    | 'answersAsk'
    | 'getPackRegistration'
    | 'onRegistrationChanged'
  >;
  /** The systems the bus runs, by id; defaults to every system in `registry` */
  systems?(): ReadonlyMap<string, PackSystemLogic>;
  /** Delivers a message to a surface, on the connection it names or on every one */
  onOutgoing(message: Message, client?: string): void;
  /** Gives the bus what reaches it from outside, until what this returns is called */
  listen(bus: Pick<BackendBus, 'send' | 'ask'>): () => void;
  /**
   * Packs whose frontend code a client loads after connecting. A connection's CLIENT_CONNECTED, and a
   * pack's activation, skip their systems: the client sends PACK_CLIENT_CONNECTED for each once it has
   * tried to load the pack's frontend (whether or not that loaded any surfaces), and again each time its
   * subscription reconnects, so they get it once per client connection.
   */
  clientLoadedPacks?(): Iterable<string>;
  /** Messages the bus sends to clients after each client connection's CLIENT_CONNECTED reached the systems */
  connectedEvents?(): Message[];
  /** Optional clock override; defaults to standard wall time + `setTimeout`. */
  clock?: Clock;
  /** Optional transactional wrapper passed to `@apackdev/state`'s `system({ transact })`. */
  transact?: Transact;
  /** Optional observer invoked for every `@apackdev/state` kernel defect in addition to `reportError`. */
  onDefect?(defect: Defect): void;
  /** Optional observer invoked after every `@apackdev/state` step commits. */
  onStep?(step: StepLog): void;
  /** Optional observer of every event as its turn comes (including `OUTGOING` before a client connects). */
  onEvent?(event: BackendEvents): void;
}

/** Something waiting for its turn. `dropped` is called instead of `run` when the bus stopped before that came */
interface Waiting {
  run(): void;
  dropped?(): void;
}

/**
 * What the code is part of that the bus runs, with all that it starts: one step of a system, a command, the handling of
 * what came. A state's `setup` is a step of its own, which ends with its cleanup
 */
interface Work {
  /** How often the data had been replaced when it began */
  readonly began: number;
  hasEnded: boolean;
}

/** Creates a backend bus backed by one shared `@apackdev/state` `System`. */
export function createBus(options: BusOptions): BackendBus {
  const { registry, transact = (unit) => unit() } = options;
  const systems = options.systems ?? registry.getRegisteredSystems;
  const clientLoadedPacks = () => new Set(options.clientLoadedPacks?.() ?? []);
  const errorListeners = new Set<(error: unknown) => void>();
  const notifyError = (error: unknown) => {
    for (const listener of errorListeners) {
      try {
        listener(error);
      } catch {
        // An observer failing must not break other observers
      }
    }
  };

  let started = false;
  const waiting: Waiting[] = [];
  let handling = false;
  /** Whether a system is taking a step, which one does by itself when a wait of its is over or its work has ended */
  let stepping = false;
  const cleanups = createCleanups();

  /** What runs now is part of. What is part of any writes its rows only in write units */
  const inWork = new AsyncLocalStorage<Work>();
  let replacements = 0;
  let isReplacing = false;
  function beginWork() {
    const work: Work = { began: replacements, hasEnded: false };
    return {
      run: <T>(code: () => T): T => inWork.run(work, code),
      end: () => {
        work.hasEnded = true;
      },
    };
  }
  /** Whether what runs now was ended, and the data replaced since it began: its code may still run, and it does nothing */
  const isOver = (): boolean => {
    const work = inWork.getStore();
    return work !== undefined && work.hasEnded && work.began < replacements;
  };

  const sys = system({
    side: 'backend',
    name: 'backend',
    clock: options.clock ?? defaultClock,
    transact: (unit) => {
      const step = beginWork();
      stepping = true;
      try {
        return cleanups.heard(
          step.run(() => transact(unit)),
          step.end,
        );
      } finally {
        stepping = false;
      }
    },
    ...(options.onStep ? { log: options.onStep } : {}),
    onDefect: (defect) => {
      const error = defect.error ?? new Error(defect.message);
      reportError({
        source: defect.ref ?? HOST.bus,
        operation: 'state',
        severity: 'diagnostic',
        error,
      });
      options.onDefect?.(defect);
    },
  });

  /** Has `next` handled in its turn: now, when nothing is being handled and no system is in the middle of a step */
  function enqueue(next: Waiting): void {
    if (!started) {
      next.dropped?.();
      return;
    }
    waiting.push(next);
    if (handling) return;
    if (stepping) queueMicrotask(handleWaiting);
    else handleWaiting();
  }

  function handleWaiting(): void {
    if (handling) return;
    handling = true;
    let first: { error: unknown } | undefined;
    beginWork().run(() => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        try {
          next.run();
        } catch (error) {
          notifyError(error);
          first ??= { error };
        }
      }
    });
    handling = false;
    if (first) throw first.error;
  }

  const handles = new Map<string, RunningSystemRef>();
  const isRunning = (ref: string) => handles.has(ref);
  /** Tells a system an event, as the handling of what came on `client`'s connection */
  const tell = (ref: string, event: StateEvent, client?: string) => _serveClient(client, () => sys.port.tell(ref, event));

  const commands = createCommandRunner(registry, { transact, beginWork });
  const router = createRouter({
    registry,
    commands,
    systems: { isRunning, tell, ask: sys.port.ask },
    onOutgoing: (message, client) => options.onOutgoing(message, client),
    onFact: send,
  });
  const announcer = createAnnouncer({
    registry,
    systemIds: () => systems().keys(),
    clientLoadedPacks,
    isRunning,
    tell,
    ...(options.connectedEvents ? { connectedEvents: options.connectedEvents } : {}),
    sendOutgoing: (message) => send({ type: 'OUTGOING', message }),
  });

  function makeRunningRef(id: string, handle: Handle<unknown, never, Asks>): RunningSystemRef {
    const isThis = () => handles.get(id)?.handle === handle;
    return {
      ref: id,
      handle,
      read: () => (isThis() ? (sys.read(handle) as StateSystemValue | undefined) : undefined),
      send: (event) =>
        enqueue({
          run: () => {
            if (isThis()) tell(id, event);
          },
        }),
    };
  }

  /** Starts those of `systemIds` that are registered, and returns which those are */
  function startSystems(systemIds: Iterable<string>): string[] {
    const registered = systems();
    const starting = [...systemIds].filter((id) => registered.has(id));
    for (const id of starting) {
      const entry = registered.get(id)!;
      if (!isState(entry)) {
        throw new Error(`Backend system "${id}" must be an @apackdev/state State definition.`);
      }
      handles.set(id, makeRunningRef(id, sys.start(id, entry as State<Shape, StateEvent, Asks>)));
    }
    return starting;
  }

  function stopSystems(systemIds: Iterable<string>): void {
    for (const id of systemIds) {
      const running = handles.get(id);
      if (!running) continue;
      handles.delete(id);
      sys.stop(running.handle);
    }
  }

  /** Starts a pack's systems, which hear that a client is here before anything that waits for its turn */
  function startPack(packId: string, systemIds: string[]): void {
    const starting = startSystems(systemIds);
    if (starting.length > 0 && !clientLoadedPacks().has(packId)) announcer.systemsStarted(starting);
  }

  function handle(event: BackendEvents): void {
    options.onEvent?.(event);
    switch (event.type) {
      case 'INCOMING':
        router.tell(event.message, event.client);
        break;
      case 'OUTGOING':
        if (announcer.clientSeen) router.sendToSurface(event.message, event.client);
        break;
      case 'CLIENT_CONNECTED':
        announcer.clientConnected();
        break;
      case 'PACK_CLIENT_CONNECTED':
        announcer.packClientConnected(event.packId);
        break;
      case 'DATA_REPLACED':
        isReplacing = false;
        replacements += 1;
        announcer.fact(event);
        break;
      case 'PACK_CHANGED':
      case 'DATA_CHANGED_ELSEWHERE':
        announcer.fact(event);
        break;
      case 'RELOAD_PACK':
        announcer.packStarting(event.packId);
        stopSystems(event.systemIds);
        startPack(event.packId, event.systemIds);
        break;
      case 'ACTIVATE_PACK':
        announcer.packStarting(event.packId);
        startPack(event.packId, event.systemIds);
        break;
      case 'TEARDOWN_PACK':
        announcer.packStopped(event.packId);
        stopSystems(event.systemIds);
        if (event.afterStop) enqueue({ run: event.afterStop, dropped: event.afterStop });
        break;
    }
  }

  function send(event: BackendEvents): void {
    if (event.type === 'INCOMING' && isOver()) return;
    enqueue({ run: () => handle(event), ...(event.type === 'TEARDOWN_PACK' && { dropped: event.afterStop }) });
  }

  function ask(request: BusAsk): () => void {
    let leave: (() => void) | undefined;
    // Answered, or left by whoever asked
    let over = false;
    const end = (outcome: PortOutcome) => {
      if (over) return;
      over = true;
      request.onDone(outcome);
    };
    const refuse = (kind: 'abandoned' | 'unavailable', message: string) => end({ ok: false, failure: { kind, message } });
    if (isOver()) {
      refuse('abandoned', 'Whoever asked was stopped');
      return () => {};
    }
    enqueue({
      run: () => {
        if (over) return;
        if (isReplacing && splitRef(request.to)?.packId !== HOST_PACK_ID) {
          refuse('unavailable', "apack's data is being replaced. Try again when that's done.");
          return;
        }
        leave = router.ask({
          ...request,
          onProgress: (update) =>
            enqueue({
              run: () => {
                if (!over) request.onProgress(update);
              },
            }),
          onDone: (outcome) => enqueue({ run: () => end(outcome), dropped: () => end(outcome) }),
        });
        // Whoever asked left as it started
        if (over) leave();
      },
      dropped: () => refuse('unavailable', `"${request.to}" isn't running, so it can't answer "${request.name}"`),
    });
    return () => {
      if (over) return;
      over = true;
      leave?.();
    };
  }

  const stops: Array<() => void> = [];

  const bus: BackendBus = {
    system: sys,
    get status() {
      if (!started) return 'stopped';
      return announcer.clientSeen ? 'clientSeen' : 'awaitingClient';
    },
    start() {
      if (started) return bus;
      started = true;
      announcer.reset();
      stops.push(
        // What the systems broadcast. A backend asks nothing of a window and follows nothing there
        sys.attach({
          tell: (to, event) => send({ type: 'OUTGOING', message: { to, event: event as StateEvent } }),
          ask: (_to, _name, _args, _progress, done) => {
            done({ ok: false, failure: { kind: 'unavailable', message: 'Backend systems cannot ask a window' } });
            return () => {};
          },
          follow: (_feature, _view, _args, _updated, failed) => {
            failed({ kind: 'unavailable', message: 'Backend systems cannot follow a window view' });
            return { stop: () => {} };
          },
        }),
      );
      if (options.transact) {
        stops.push(_registerWritingWork(() => (inWork.getStore() ? { needsUnits: true, isOver: isOver() } : undefined)));
      }
      // Before the systems start, so what they send as they do is heard
      stops.push(options.listen({ send, ask }), commands.open());
      enqueue({ run: () => void startSystems(systems().keys()) });
      return bus;
    },
    stop() {
      if (!started) return cleanups.ended();
      // The commands first, while the bus still delivers, so whoever asked hears that theirs stopped
      for (const stop of stops.splice(0).reverse()) stop();
      started = false;
      const left = waiting.splice(0);
      handles.clear();
      sys.stop();
      for (const { dropped } of left) {
        try {
          dropped?.();
        } catch (error) {
          notifyError(error);
        }
      }
      return cleanups.ended();
    },
    endWork() {
      const { promise, resolve } = Promise.withResolvers<void>();
      const run = () => {
        isReplacing = true;
        replacements += 1;
        commands.end((packId) => packId !== HOST_PACK_ID);
        announcer.dataReplacing();
        resolve(cleanups.ended());
      };
      enqueue({ run, dropped: () => resolve(cleanups.ended()) });
      return promise;
    },
    send,
    ask,
    getSystem: (id) => handles.get(id),
    read: (id) => handles.get(id)?.read(),
    subscribe: (listener) => sys.subscribe((changed) => listener(changed)),
    onError: (listener) => {
      errorListeners.add(listener);
      return () => {
        errorListeners.delete(listener);
      };
    },
  };

  return bus;
}
