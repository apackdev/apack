// A test app: the pack's registered systems under the app's bus core, with a client the test drives.
import type { Clock, Port, StepLog, System } from '@apackdev/state';
import { createBus, findCommand, type BackendBus } from '@apackdev/host/bus';
import { resolveName, resolveRegistered } from '@apackdev/sdk/ids';
import type { PackLifecycleHooks, PackRegistration, PackSystemLogic, ViewRequest, ViewUpdate } from '@apackdev/sdk/framework';
import { createViewHost } from '@apackdev/host/views';
import { boundEars } from '@apackdev/sdk/ears';
import { _askOver, type AskName, type Message, type UntypedAskOutcome } from '@apackdev/sdk/events';
import { testRootEvents, testRunHistory } from '@apackdev/sdk/testing';
import type { RunNodeId } from '@apackdev/sdk/services';
import { untypedQuery } from '@apackdev/sdk/ears';
import { getDesignated, hasDesignation } from '@apackdev/sdk/designations';
import { stepRegistry } from '@apackdev/sdk/steps';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { processWork, watchWork, type Watch } from '@apackdev/sdk/progress';
import { tellFeaturesTheirSettings } from '@apackdev/host/settings';

export type { Message };

/** An event a surface receives, exactly as the system that sent it wrote it */
export type SurfaceEvent = Message['event'];

export interface StartAppOptions {
  /**
   * The systems to run, when a test needs only some of those registered, named as `tell` names them: the pack's own by
   * feature id, another's as `<packId>/<featureId>`
   */
  systems?: readonly string[] | '*';
  /** Optional observer invoked after every committed `@apackdev/state` step on the backend bus. */
  onStep?: (step: StepLog) => void;
  /** Optional `@apackdev/state` clock (e.g. `manualClock(...)`) for deterministic timer/schedule tests. */
  clock?: Clock;
}

/** A step a flow ran: its node in the run history (`services.runHistory`) */
export interface FlowRunStep {
  runNodeId: string;
  label: string;
  /** `step` or `flow` (a subflow) */
  kind: string;
  status: string;
  /**
   * What the step was given — its settings, with what it mapped from the event and earlier steps — as its run node
   * records it: bounded, so a long value is a `{ value, _truncated }` marker
   */
  input: Record<string, unknown>;
  /** What the step returned, once it ran, or `{ error }` when it failed */
  result?: unknown;
}

export interface RunFlowOptions {
  /** The event to send, as a client sends one to the brain; without one, the entry tracks the flow ran when it started */
  event?: string;
  /** The event's payload */
  data?: unknown;
  /** Gives up after this long on the clock, for a case asserting the flow does not finish; see `nextEmit` */
  timeoutMs?: number;
}

export interface FlowRun {
  /** The run nodes of the flow's tracks the event triggered */
  eventRunNodeIds: string[];
  /** The steps those tracks ran, in the order they started */
  steps: FlowRunStep[];
}

/** One subscription to a view, as a window's `useView` holds it */
export interface TestView<Result = unknown> {
  /** Every update delivered so far, in order: results, and errors from a view that threw or a pack that isn't running */
  readonly updates: ReadonlyArray<ViewUpdate<Result>>;
  /**
   * The next update after those an earlier `next` returned, waiting for it for as long as the test's processes work,
   * or for `timeoutMs` on the clock when given (see `nextEmit`)
   */
  next(options?: { timeoutMs?: number }): Promise<ViewUpdate<Result>>;
  /** Unsubscribes, as a window's component unmounting does; the app stopping does it too */
  stop(): void;
}

/** A running backend system in a `TestApp`. */
export interface TestSystem {
  readonly ref: string;
  /** Current committed `@apackdev/state` snapshot (`{ at?, data, pending? }`). */
  read(): {
    readonly at?: string;
    readonly data: Record<string, unknown>;
    readonly pending?: Record<string, unknown>;
  };
  /** Sends an event directly to this system. */
  send(event: { type: string; [key: string]: unknown }): void;
}

export interface TestApp {
  /** Sends CLIENT_CONNECTED, as a client connecting does; systems send their startup data */
  connect(): Promise<void>;
  /**
   * Ends a connection, as a window closing or a socket dropping does: what was asked on it is stopped and answered
   * `disconnected`, and what the app keeps for it goes (`onConnectionEnded`).
   */
  endConnection(client: string): Promise<void>;
  /**
   * Tells a system an event, named as `tell` names it (the pack's own by feature id, a dependency's as
   * `<packId>/<featureId>`), whether or not a client connected. With `client` it comes on that connection, as from a
   * window, which any name stands for (`currentClient()` answers it); without, as from another system.
   */
  send(systemId: string, event: { type: string; [key: string]: unknown }, options?: { client?: string }): Promise<void>;
  /**
   * Asks a feature one of its commands, or its system one of its declared asks, by name and with its arguments, and
   * answers with how it ended — its answer, or why it was not done — as the app answers a window's or a system's ask:
   * through the bus, so an ask the system's state does not take is answered `unavailable`. A command runs whichever
   * `systems` the app was started with. With `client`, the ask arrives on that connection, as a window's does, and what
   * answers it is handed it; without, it arrives as another system's would.
   */
  ask(
    feature: string,
    name: AskName,
    args?: object,
    options?: { client?: string; signal?: AbortSignal; heard?: (update: unknown) => void },
  ): Promise<UntypedAskOutcome>;
  /**
   * The events delivered to one frontend surface (by `broadcast`, once connected), in order, exactly as
   * sent; the surface named as the pack names it (its own by feature id, any other as `<packId>/<featureId>`).
   * Readable after `stop`
   */
  emitted(surface: string): SurfaceEvent[];
  /**
   * The next event of `type` sent to `surface` (named as in `emitted`) that no earlier `nextEmit` returned,
   * waiting for it if needed.
   *
   * **Waited for while the test's processes work, not for a fixed time.** What answers is this process's systems and
   * what they start (`git` above all), so a busy machine makes the event late and never stops it; the wait gives up
   * only once the tree has done nothing for `IDLE_MS`. `timeoutMs` is the clock instead, and is for one case only:
   * asserting that an event does **not** come, where a short window is the claim being made.
   */
  nextEmit(surface: string, type: string, options?: { timeoutMs?: number }): Promise<SurfaceEvent>;
  /** Resolves once the actors have no queued work left (zero-delay raises and settled promises included) */
  settle(): Promise<void>;
  /**
   * Runs an event through a running flow on the brain (the app's designated `brain` and `settings` systems must be
   * running), as the app does: the brain runs the root flow (`root: true`) and the subflows it spawns, and an event
   * reaches every running flow. Resolves once every track of the flow labelled `label` that the event triggered
   * has finished: its steps completed or failed, apart from steps that wait by design (keep-alive) and subflows
   * left only waiting. Without `event`, resolves with the entry tracks the flow ran when it started.
   *
   * It returns the tracks the event itself triggered. Tracks started by events those tracks send (a `fire` step,
   * a `TRIGGER_BRAIN_EVENT` sent to the brain's role) aren't in the result: `settle()` after it, then read them with `flowSteps`. It doesn't
   * connect the app: flows run and report without a client, as they do in the app.
   */
  runFlow(label: string, options?: RunFlowOptions): Promise<FlowRun>;
  /** The steps a flow (the root flow or a subflow, by label) has run so far in this app. Readable after `stop` */
  flowSteps(label: string): FlowRunStep[];
  /** The `@apackdev/state` `System` running this test app's backend systems. */
  readonly stateSystem: System;
  /** A running backend system */
  system(systemId: string): TestSystem;
  /**
   * Subscribes to a feature's view as a window does (`useView`), the feature named as `tell` names a
   * system. Each call is its own subscriber, so two of them stand in for two windows; subscribers asking for the
   * same view with the same arguments share one watch, as the app's do. Ended when the app stops.
   */
  watchView<Result = unknown>(feature: string, view: string, args?: unknown): TestView<Result>;
  /** How many distinct views are being watched in this test file, and how many subscriptions share them */
  viewStats(): { views: number; subscriptions: number };
  /**
   * Stops the systems and ends pending `nextEmit`/`runFlow` waits with an "app stopped" error; later calls (`connect`,
   * `send`, `nextEmit`, `settle`, `runFlow`, `system`) fail with it too. Once no app runs, it runs each registered
   * pack's `lifecycle.onShutdown`, as the app does when it stops a pack, so state its modules keep outside the stopped
   * actors (schedules, listeners) doesn't reach the next test. The harness stops apps after each test.
   *
   * All of that is done when it returns. The promise it returns settles when what was still to be done then has ended: a
   * system's cleanup, or an `onShutdown`, that returned a promise. It rejects when an `onShutdown` failed.
   */
  stop(): Promise<void>;
}

/** What test apps read of the test file's registered packs (host's PackRegistry, which the published declarations can't name) */
interface AppPacks {
  getLifecycleHooks(): PackLifecycleHooks[];
  getRegisteredSystems(): Map<string, PackSystemLogic>;
  getRegisteredPackSystemIds(packId: string): string[];
  /** What each surface receives, so a test app drops a send no surface declares, as the app does */
  getSurfaceEventValidationMap(): Map<string, Set<string>>;
  /** And what each system accepts, so a send a system declares no event for is reported rather than ignored */
  getEventValidationMap(): Map<string, Set<string>>;
  /** Whether a system answers an ask, by the kinds it declares it may fail as, so one it doesn't is answered as the app answers it */
  askKinds(ref: string, type: string): readonly string[] | undefined;
  /** What a view's and a command's code is, which the view host and the bus read and follow */
  getPackRegistration(packId: string): PackRegistration | null;
  onRegistrationChanged(listener: (packId: string) => void): () => void;
}

const running = new Set<TestApp>();
/** Settles when what every stopped app was still at has ended */
let allEnded: Promise<unknown> = Promise.resolve();
const buses = new Set<BackendBus>();
const systemListeners = new Set<(changed: readonly string[]) => void>();
/** The systems of every running app, which the test file's one view host reads */
const runningSystems = {
  read: (ref: string) =>
    buses
      .values()
      .map((bus) => bus.read(ref))
      .find((value) => value !== undefined),
  subscribe(listener: (changed: readonly string[]) => void) {
    systemListeners.add(listener);
    return () => void systemListeners.delete(listener);
  },
};
/** Stops telling systems their settings. One teller for the file: what it sends reaches every running app */
let stopTellingSettings: (() => void) | undefined;
let registry: AppPacks | undefined;
let packId: string | undefined;
/** What the harness uses of the host's view host, in published types: the declarations can't name `@apackdev/host` */
interface TestViews {
  watch(request: ViewRequest, observer: (update: ViewUpdate) => void): { stop(): void; caughtUp(then: () => void, soon: boolean): void };
  stats(): { views: number; subscriptions: number };
  close(): void;
}
let views: TestViews | undefined;

/** @internal The harness sets the registry apps run the systems of, and the pack's id, which its bare system ids map with */
export function setAppPacks(packs: AppPacks, id?: string): void {
  views?.close();
  registry = packs;
  packId = id;
  // The test file's views, on whichever engine is bound when each starts: a test's reset binds a fresh one
  views = createViewHost({ ears: boundEars, packs, systems: runningSystems });
}

/**
 * @internal Sends the bus of every running app what became of a pack, as the app's own packs feature sends its bus. In
 * published types: a declaration that named the host's bus would have every pack's type check compile the host
 */
export function sendToRunningApps(event: { type: string }): void {
  for (const bus of buses) bus.send(event as Parameters<BackendBus['send']>[0]);
}

/** @internal The test file's views, which apps and the harness's shell subscribe to as the app's windows do */
export function testViews(): TestViews {
  packs();
  return views!;
}

function packs(): AppPacks {
  if (!registry) throw new Error('Call setupPackTests() from a vitest setup file before startApp()');
  return registry;
}

/**
 * @internal The harness stops apps a test left running, and waits for every one the test stopped too, whose systems may
 * still be writing; throws once all have ended if a pack's shutdown failed
 */
export async function stopRunningApps(): Promise<void> {
  const stops = await Promise.allSettled([...running].map((app) => app.stop()));
  await allEnded;
  const failures = stops.filter((stop) => stop.status === 'rejected').map(({ reason }) => reason as unknown);
  if (failures.length > 0) throw failures.length === 1 ? failures[0] : new AggregateError(failures, 'Stopping the test apps failed');
}

const describeError = (error: unknown) => errorMessage(error);

/**
 * Runs each registered pack's `lifecycle.onInit` in registration order (dependencies first), as the API does at boot
 * before it starts the systems. The first app of a test starts the packs and the last one to stop shuts them down,
 * so each test's apps run between one onInit and one onShutdown.
 */
async function startPacks(): Promise<void> {
  for (const lifecycle of packs().getLifecycleHooks()) {
    try {
      if (lifecycle.onInit) boundEars().transact(() => lifecycle.onInit!());
    } catch (error) {
      // The app stops such a pack and goes on without it. What a test is about is that pack, so no app of the test's runs, and
      // the packs are shut down again for the next start
      const failures = await shutDownPacks();
      const shutdown = failures.length > 0 ? ` Shutting the packs down after it failed too: ${failures.join(', ')}` : '';
      throw new Error(`A pack's lifecycle.onInit failed when the test app started: ${describeError(error)}.${shutdown}`, { cause: error });
    }
  }
}

/** Runs each registered pack's `lifecycle.onShutdown` at once, as the app does when it stops. Resolves with why any failed */
async function shutDownPacks(): Promise<string[]> {
  const failures: string[] = [];
  const ends = packs()
    .getLifecycleHooks()
    .map(async (lifecycle) => {
      try {
        await lifecycle.onShutdown?.();
      } catch (error) {
        failures.push(describeError(error));
      }
    });
  await Promise.all(ends);
  return failures;
}

/** The registered system a name stands for, as the pack under test's `tell` resolves it */
const resolveSystemId = (name: string, registered: ReadonlyMap<string, PackSystemLogic>): string =>
  resolveRegistered('system', name, { packId, registered: [...registered.keys()] });

/**
 * The registered surface a name stands for, as the pack under test's own `broadcast` resolves it. A name no
 * surface is registered under throws at once, rather than leaving a wait for its events to time out.
 */
const resolveSurfaceId = (name: string): string =>
  resolveRegistered('surface', name, { packId, registered: [...packs().getSurfaceEventValidationMap().keys()] });

/** One event loop turn, after zero-delay timers already queued */
const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type RunNodeSpawned = SurfaceEvent & {
  type: 'RUN_NODE_SPAWNED';
  runNode: { id: string; label?: string; kind?: string; eventType?: string };
  flowRunNodeId: string;
  eventRunNodeId?: string;
};
type RunNodeUpdated = SurfaceEvent & { type: 'RUN_NODE_UPDATED'; data: { runNodeId: string; status: string } };

const isSpawn = (event: SurfaceEvent): event is RunNodeSpawned => event.type === 'RUN_NODE_SPAWNED';
const isUpdate = (event: SurfaceEvent): event is RunNodeUpdated => event.type === 'RUN_NODE_UPDATED';

/** A run node as the run history holds it: the brain keeps every node there, a finished run's included */
const readRunNode = (id: string) => testRunHistory().get(id as RunNodeId);

/** The label of the flow a flow node runs */
const flowLabelOf = (flowRunNodeId: string): string | undefined => {
  const flowId = readRunNode(flowRunNodeId)?.flowId;
  return flowId === undefined ? undefined : String((untypedQuery.ids(flowId).pickAll() as Array<{ label?: string }>)[0]?.label ?? flowId);
};

function runStep(spawned: RunNodeSpawned): FlowRunStep {
  const node = readRunNode(spawned.runNode.id);
  return {
    runNodeId: spawned.runNode.id,
    label: String(node?.label ?? spawned.runNode.label ?? ''),
    kind: String(node?.kind ?? spawned.runNode.kind ?? ''),
    status: String(node?.status ?? ''),
    input: node?.input ?? {},
    ...(node?.result !== undefined && { result: node.result }),
  };
}
const SETTLE_LIMIT = 1000;

/** Starts the named registered systems under the bus. The harness stops it after the test. */
export async function startApp(options: StartAppOptions = {}): Promise<TestApp> {
  const registered = packs().getRegisteredSystems();
  // In registration order, as the app spawns them (a pack's settings system before the systems that use it)
  const { systems: asked = '*' } = options;
  const named = asked === '*' ? undefined : new Set(asked.map((id) => resolveSystemId(id, registered)));
  const systems = named ? new Map([...registered].filter(([id]) => named.has(id))) : registered;

  const emitted: Message[] = [];
  const taken = new Set<number>();
  /** Pending waits for emitted events or run reports: each checks again on every event, and ends when the app stops */
  const waits = new Set<{ attempt(): boolean; end(error: Error): void }>();
  const wakeWaits = () => {
    for (const wait of waits) wait.attempt();
  };
  /** The brain's run reports (RUN_NODE_SPAWNED, RUN_NODE_UPDATED), from its start: recorded before a client connects too */
  const reports: Array<RunNodeSpawned | RunNodeUpdated> = [];
  /** The label of the flow each reported node ran in, and of the flow each flow node runs (`flow:<id>`) */
  const flowLabels = new Map<string, string>();
  const record = (event: SurfaceEvent) => {
    if (!isSpawn(event) && !isUpdate(event)) return;
    reports.push(event);
    if (isSpawn(event)) {
      const flowLabel = flowLabelOf(event.flowRunNodeId);
      if (flowLabel !== undefined) flowLabels.set(event.runNode.id, flowLabel);
      if (event.runNode.kind === 'flow') {
        // A subflow's node carries its step's label: the flow it runs is its own label
        const subflowLabel = flowLabelOf(event.runNode.id);
        if (subflowLabel !== undefined) flowLabels.set(`flow:${event.runNode.id}`, subflowLabel);
      }
    }
    wakeWaits();
  };
  const stopRecording = [
    testRootEvents.onOutgoing((message) => {
      emitted.push(message);
      wakeWaits();
    }),
  ];

  const finished = (runNodeId: string) =>
    reports.some((e) => isUpdate(e) && e.data.runNodeId === runNodeId && (e.data.status === 'completed' || e.data.status === 'failed'));
  const brainRunning = () => {
    const brainId = hasDesignation('brain') ? getDesignated('brain') : undefined;
    const snap = brainId === undefined ? undefined : bus.read(brainId);
    return snap?.at === 'running' || (typeof snap?.at === 'string' && snap.at.startsWith('running.'));
  };
  /** The running flows' run nodes and labels: the root flow's, and each subflow's not yet finished */
  /** The brain's session root: the newest root run still active */
  const rootRun = () =>
    testRunHistory()
      .findRuns()
      .find((run) => run.parentId === undefined && run.status === 'active');
  const runningFlows = (): Array<{ runNodeId: string; label: string }> => [
    ...(brainRunning() && rootRun() ? [{ runNodeId: rootRun()!.id, label: flowLabelOf(rootRun()!.id) ?? '' }] : []),
    ...reports
      .filter(isSpawn)
      .filter((e) => e.runNode.kind === 'flow' && !finished(e.runNode.id))
      .map((e) => ({ runNodeId: e.runNode.id, label: flowLabels.get(`flow:${e.runNode.id}`) ?? '' })),
  ];
  const runningFlowRunNodes = (label: string) =>
    runningFlows()
      .filter((flow) => flow.label === label)
      .map((flow) => flow.runNodeId);
  const runningFlowLabels = () => runningFlows().map((flow) => flow.label);

  let activity = 0;
  let stopped = false;
  /** Whether the packs are up, so a start that failed before they were doesn't shut them down twice */
  let packsUp = false;
  const bus: BackendBus = createBus({
    registry: packs(),
    systems: () => systems,
    ...(options.clock ? { clock: options.clock } : {}),
    transact: (fn) => boundEars().transact(fn),
    onOutgoing: (message, client) => testRootEvents.emitOutgoing(message, client),
    listen: ({ send }) => {
      const unsubscribes = [
        testRootEvents.onConnected(() => send({ type: 'CLIENT_CONNECTED' })),
        testRootEvents.onSystemSend((message, client) => send({ type: 'INCOMING', message, client })),
        testRootEvents.onSurfaceSend((message, client) => send({ type: 'OUTGOING', message, client })),
        testRootEvents.onAsk(askingOn(undefined).ask),
      ];
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    onStep: (step) => {
      activity++;
      options.onStep?.(step);
    },
    onEvent: (event) => {
      activity++;
      // What systems send the bus for clients, connected or not
      if (event.type === 'OUTGOING') {
        record(event.message.event);
      }
    },
  });

  /** What is asked and not answered yet, by the connection it came on */
  const unanswered = new Set<{ client: string | undefined; disconnect(): void }>();
  /** Asks this app's bus as what is on `client`'s connection does, or as the backend does without one */
  const askingOn = (client: string | undefined): Pick<Port, 'ask'> => ({
    ask(to, name, args, onProgress, onDone) {
      activity++;
      const asking = {
        client,
        disconnect: () => {
          leave();
          onDone({ ok: false, failure: { kind: 'disconnected', message: 'The link closed' } });
        },
      };
      unanswered.add(asking);
      const leaveBus = bus.ask({
        to,
        name,
        args,
        client,
        onProgress,
        onDone: (outcome) => {
          activity++;
          unanswered.delete(asking);
          onDone(outcome);
        },
      });
      const leave = () => {
        unanswered.delete(asking);
        leaveBus();
      };
      return leave;
    },
  });
  /** Refuses a connection nobody could name: `sendToWindow` and `onConnectionEnded` go by the name */
  const connection = (client: string | undefined): string | undefined => {
    if (client === '') throw new Error("client: '' names no connection. Pass any other name, or leave it out to stand in for a system.");
    return client;
  };

  const stoppedError = () => new Error('The test app stopped (its test ended, or app.stop() ran) before this finished');
  /** The view subscriptions this app opened, which its stop ends */
  const watched = new Set<{ stop(): void }>();
  /** Resolves with what `check` finds once an event makes it find something; rejects when the app stops first */
  /**
   * With `clockMs`, the wait ends on the clock, for a case asserting that nothing comes; without it, once this
   * process's tree stops working (`watchWork`), so that load makes an answer late and never makes it a failure
   */
  const waitForEmitted = <T>(check: () => T | undefined, clockMs: number | undefined, describe: () => string) =>
    new Promise<T>((resolve, reject) => {
      if (stopped) return reject(stoppedError());
      let timer: ReturnType<typeof setTimeout> | undefined;
      let watch: Watch | undefined;
      const end = (settleWait: () => void) => {
        clearTimeout(timer);
        void watch?.stop();
        waits.delete(wait);
        settleWait();
      };
      const wait = {
        attempt: () => {
          const found = check();
          if (found === undefined) return false;
          end(() => resolve(found));
          return true;
        },
        end: (error: Error) => end(() => reject(error)),
      };
      if (wait.attempt()) return;
      waits.add(wait);
      if (clockMs !== undefined) {
        timer = setTimeout(() => wait.end(new Error(`${describe()} (waited ${clockMs}ms)`)), clockMs);
        return;
      }
      watch = watchWork({
        work: processWork(process.pid),
        onRefused: (why) => wait.end(new Error(`${describe()} Waited while the test's processes worked, until they ${why}.`)),
      });
    });

  /**
   * The app's calls still running: a stop ends them, and nobody need await one after that. A call made after the stop
   * rejects the same way, and is handled too, so `void app.nextEmit(…)` after it isn't an unhandled rejection.
   */
  const calls = new Set<Promise<unknown>>();
  const call = <T>(run: () => Promise<T>): Promise<T> => {
    if (stopped) {
      const rejected = Promise.reject(stoppedError());
      rejected.catch(() => {});
      return rejected;
    }
    const promise = run().finally(() => calls.delete(promise));
    calls.add(promise);
    return promise;
  };

  /** Settles, or throws `timedOut()` once `deadline` passes first */
  const settle = async (deadline = Infinity, timedOut?: () => string) => {
    for (let ticks = 0; ticks < SETTLE_LIMIT; ticks++) {
      if (timedOut && Date.now() > deadline) throw new Error(timedOut());
      const before = activity;
      await macrotask();
      if (activity === before) return;
    }
    throw new Error(`The app didn't settle after ${SETTLE_LIMIT} event loop turns: a system keeps sending events`);
  };

  /** The one cause of "Sent: nothing" that the failure message cannot otherwise show, said when it applies */
  const beforeAClient = (): string =>
    bus.status === 'awaitingClient'
      ? ' No client has connected, and the bus drops what is sent to surfaces until one does: `await app.connect()` before the send.'
      : '';

  const app: TestApp = {
    connect: () =>
      call(async () => {
        testRootEvents.emitConnected();
        await settle();
      }),
    endConnection: (client) =>
      call(async () => {
        for (const asking of unanswered) if (asking.client === client) asking.disconnect();
        testRootEvents.emitConnectionEnded(client);
        await settle();
      }),
    send: (systemId, event, options) =>
      call(async () => {
        testRootEvents.emitSystemSend({ to: resolveSystemId(systemId, systems), event }, connection(options?.client));
        await settle();
      }),
    ask: (feature, name, args = {}, { client, ...options } = {}) =>
      call(async () => {
        const ref = resolveName(feature, packId);
        const to = findCommand(packs(), ref, name) ? ref : resolveSystemId(feature, systems);
        return _askOver(askingOn(connection(client)), to, name, args, options);
      }),
    emitted(surface) {
      const id = resolveSurfaceId(surface);
      return emitted.filter((message) => message.to === id).map((message) => message.event);
    },
    nextEmit: (surface, type, { timeoutMs } = {}) =>
      call(async () => {
        const id = resolveSurfaceId(surface);
        return waitForEmitted(
          () => {
            const index = emitted.findIndex((message, i) => !taken.has(i) && message.to === id && message.event.type === type);
            if (index === -1) return undefined;
            taken.add(index);
            return emitted[index].event;
          },
          timeoutMs,
          () => {
            const sent = emitted.map((message) => `${message.to}:${message.event.type}`).join(', ') || 'nothing';
            return `No ${type} sent to ${id}. Sent: ${sent}.${beforeAClient()}`;
          },
        );
      }),
    settle: () => call(() => settle()),
    runFlow: (label, { event, data, timeoutMs } = {}) =>
      call(async () => {
        const brainId = hasDesignation('brain') ? getDesignated('brain') : undefined;
        if (!brainId || !systems.has(brainId)) {
          throw new Error("runFlow runs flows on the brain: start the app with the brain system, startApp({ systems: ['brain', …] })");
        }
        const flows = untypedQuery('Flow').pickAll() as Array<{ label?: string }>;
        if (!flows.some((flow) => flow.label === label)) {
          throw new Error(`No flow "${label}". Flows: ${flows.map((flow) => flow.label).join(', ') || 'none (apply the content first)'}`);
        }
        const flowRunNodeIds = runningFlowRunNodes(label);
        if (flowRunNodeIds.length === 0) {
          const runningLabels = [...new Set(runningFlowLabels())];
          const ranAndFinished = reports.some(
            (e) => isSpawn(e) && e.runNode.kind === 'flow' && flowLabels.get(`flow:${e.runNode.id}`) === label,
          );
          const why = ranAndFinished
            ? 'it ran and finished'
            : 'the brain runs the root flow (root: true) and the subflows running flows spawn: make it one of those, and import flows before startApp';
          throw new Error(
            `Flow "${label}" isn't running: ${why}. ${runningLabels.length > 0 ? `Running: ${runningLabels.join(', ')}` : 'No flow is running'}.`,
          );
        }

        const eventType = event ?? 'flow.entry';
        const deadline = timeoutMs === undefined ? Infinity : Date.now() + timeoutMs;
        // An event's tracks are the ones it triggers from here; entry tracks ran when the flow started
        const cursor = event === undefined ? 0 : reports.length;
        const since = () => reports.slice(cursor);
        const timedOut = () =>
          `Flow "${label}" didn't finish "${eventType}"${timeoutMs === undefined ? '' : ` within ${timeoutMs}ms`}. Steps so far: ${
            since()
              .filter(isSpawn)
              .filter((e) => e.runNode.kind !== 'event' && flowRunNodeIds.includes(e.flowRunNodeId))
              .map((e) => `${e.runNode.label} (${runStep(e).status})`)
              .join(', ') || 'none'
          }.`;
        if (event !== undefined) {
          testRootEvents.emitSystemSend({ to: brainId, event: { type: 'TRIGGER_BRAIN_EVENT', eventType: event, payload: data } });
          await settle(deadline, timedOut);
        }

        const triggered = () =>
          since().filter(
            (e): e is RunNodeSpawned =>
              isSpawn(e) && flowRunNodeIds.includes(e.flowRunNodeId) && e.runNode.kind === 'event' && e.runNode.eventType === eventType,
          );
        if (triggered().length === 0) {
          throw new Error(`Flow "${label}" has no track for "${eventType}".`);
        }
        const done = (id: string) =>
          since().some((e) => isUpdate(e) && e.data.runNodeId === id && (e.data.status === 'completed' || e.data.status === 'failed'));
        /** Finished, or waiting by design: a waiting step, or a subflow whose own steps are all done or waiting */
        const settledNode = (spawned: RunNodeSpawned): boolean => {
          if (done(spawned.runNode.id)) return true;
          if (spawned.runNode.kind === 'flow') {
            const inner = since().filter(
              (e): e is RunNodeSpawned => isSpawn(e) && e.flowRunNodeId === spawned.runNode.id && e.runNode.kind !== 'event',
            );
            return inner.length > 0 && inner.every(settledNode);
          }
          const stepType = readRunNode(spawned.runNode.id)?.stepNodeType;
          return stepType !== undefined && stepRegistry.get(stepType)?.runtime?.waits === true;
        };
        const trackFinished = (eventRunNodeId: string) =>
          done(eventRunNodeId)
          || since()
            .filter((e): e is RunNodeSpawned => isSpawn(e) && e.eventRunNodeId === eventRunNodeId && e.runNode.id !== eventRunNodeId)
            .every(settledNode);
        const finishedTracks = () => {
          const ids = triggered().map((e) => e.runNode.id);
          return ids.every(trackFinished) ? ids : undefined;
        };
        let eventRunNodeIds: string[] | undefined;
        // A step reports completion before its flow starts the next step, so every started step can look settled
        // in between: check again once the systems have settled
        while (!eventRunNodeIds) {
          await waitForEmitted(finishedTracks, timeoutMs === undefined ? undefined : Math.max(deadline - Date.now(), 0), timedOut);
          await settle(deadline, timedOut);
          eventRunNodeIds = finishedTracks();
        }
        const tracks = new Set(eventRunNodeIds);
        return {
          eventRunNodeIds,
          steps: since()
            .filter(isSpawn)
            .filter((e) => e.runNode.kind !== 'event' && e.eventRunNodeId !== undefined && tracks.has(e.eventRunNodeId))
            .map((e) => runStep(e)),
        };
      }),
    flowSteps(label) {
      return reports
        .filter(isSpawn)
        .filter((e) => e.runNode.kind !== 'event' && flowLabels.get(e.runNode.id) === label)
        .map((e) => runStep(e));
    },
    stateSystem: bus.system,
    system(systemId) {
      if (stopped) throw stoppedError();
      const runningSystem = bus.getSystem(resolveSystemId(systemId, systems));
      if (!runningSystem) throw new Error(`System "${systemId}" isn't running`);
      return {
        ref: runningSystem.ref,
        read: () => {
          const snap = runningSystem.read();
          if (!snap) throw new Error(`System "${systemId}" isn't running`);
          return snap;
        },
        send: (event) => runningSystem.send(event),
      };
    },
    watchView<Result>(feature: string, view: string, args?: unknown): TestView<Result> {
      if (stopped) throw stoppedError();
      const updates: Array<ViewUpdate<Result>> = [];
      let read = 0;
      const sub = testViews().watch({ ref: resolveName(feature, packId), view, ...(args === undefined ? {} : { args }) }, (update) => {
        updates.push(update as ViewUpdate<Result>);
        wakeWaits();
      });
      const subscription: TestView<Result> = {
        updates,
        next: ({ timeoutMs } = {}) =>
          call(() =>
            waitForEmitted(
              () => (read < updates.length ? updates[read++] : undefined),
              timeoutMs,
              () =>
                `No update from view "${view}" of "${feature}" after the ${read} already read; it delivered: ${JSON.stringify(updates)}`,
            ),
          ),
        stop: () => {
          sub.stop();
          watched.delete(subscription);
        },
      };
      watched.add(subscription);
      return subscription;
    },
    viewStats: () => testViews().stats(),
    stop: () => (ending ??= end()),
  };

  let ending: Promise<void> | undefined;
  const end = async (): Promise<void> => {
    running.delete(app);
    for (const subscription of watched) subscription.stop();
    stopped = true;
    stopRecording.forEach((unsubscribe) => unsubscribe());
    buses.delete(bus);
    const cleanedUp = bus.stop();
    // A call the stop ends rejects for whoever awaits it, and isn't an unhandled rejection when nobody does
    for (const pending of calls) pending.catch(() => {});
    for (const wait of waits) wait.end(stoppedError());
    let shutDown: Promise<string[]> | undefined;
    if (running.size === 0) {
      stopTellingSettings?.();
      stopTellingSettings = undefined;
      // Pack modules keep state outside the stopped actors (schedules, listeners): process-wide, so once no app runs
      if (packsUp) shutDown = shutDownPacks();
    }
    const ended = Promise.all([shutDown, cleanedUp]);
    allEnded = Promise.all([allEnded, ended]);
    const [failures = []] = await ended;
    if (failures.length > 0) throw new Error(`A pack's lifecycle.onShutdown failed when the test app stopped:\n  ${failures.join('\n  ')}`);
  };

  // The app is registered before anything that can throw, so a failed start is still stopped: otherwise its
  // recorders stay subscribed to testRootEvents for the rest of the file, waking waits for a dead app.
  running.add(app);
  try {
    // `running` already holds this app, so a size of 1 means it's the first
    if (running.size === 1) await startPacks();
    // Not before: startPacks shuts the packs down again itself when it fails, and stop() must not repeat it
    packsUp = true;
    bus.subscribe((changed) => systemListeners.forEach((listener) => listener(changed)));
    stopTellingSettings ??= tellFeaturesTheirSettings();
    bus.start();
    buses.add(bus);
    await settle();
  } catch (error) {
    await app.stop();
    throw error;
  }
  return app;
}
