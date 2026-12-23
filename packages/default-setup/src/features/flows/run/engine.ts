// What starts flows: events, schedules and a person. It holds the runs that are going on and what waits for them, and
// nothing of a run that ended.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FlowTrigger } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { scheduledEvent } from '../model/schedule.ts';
import { startRun, untilStopped, type FlowEvent, type RunnableFlow, type RunTools } from './runner.ts';
import { createScheduler, realClock, type FlowClock } from './scheduler.ts';

export interface FlowEngine {
  /** The flows that are on, whenever one of them changes. What waits for one that no longer is on is let go; its run goes on */
  setFlows(flows: readonly RunnableFlow[]): void;
  /** Something happened: starts every flow that waits for it, or only `flow` */
  emit(event: FlowEvent, flow?: string): void;
  /** Runs a flow as if something had happened, on or off, and answers the id of the run */
  runNow(flow: RunnableFlow, trigger: FlowTrigger, payload: unknown): string;
  /** Ends a run where it is. False for one that isn't going on */
  stop(runId: string): boolean;
  /** Ends every run of a flow, with what waits for them */
  stopFlow(flowId: string): void;
  /** Holds every run before its next step. What happens meanwhile waits, and a schedule that comes is missed */
  pause(): void;
  resume(): void;
  readonly isPaused: boolean;
  /** Ends every run and starts no other. Settles once they have all ended */
  close(): Promise<void>;
}

export interface FlowEngineOptions {
  tools: Omit<RunTools, 'gate'>;
  clock?: FlowClock;
  /** Hears what nobody waits for an answer to: a run that failed, an event that was let go */
  warn?: (message: string, details: object) => void;
  /** Hears that flows were paused or go on */
  onPause?: (isPaused: boolean) => void;
}

/** How many events one trigger has waiting, or going on at once. A flow slower than what starts it would fill the memory */
const MOST = 100;

/** How many runs may lead to each other by the events they send: two flows that start each other would never end */
const LONGEST_CHAIN = 100;

/** The event of a run that a schedule started */
const SCHEDULED = 'schedule';

/** The flows whose runs led to the one that is going on, and it last, for as long as the code of its steps runs */
const chainOf = new AsyncLocalStorage<readonly string[]>();

/** An event, and the runs that led to it */
interface Fired {
  event: FlowEvent;
  chain: readonly string[];
}

/** How many runs of a trigger are going on, and what waits for them to end. A trigger has one only while it has a run */
interface Lane {
  running: number;
  waiting: Fired[];
}

export function createFlowEngine({ tools, clock = realClock, warn = () => {}, onPause = () => {} }: FlowEngineOptions): FlowEngine {
  let flows: ReadonlyMap<string, RunnableFlow> = new Map();
  let isClosed = false;
  let pause: PromiseWithResolvers<void> | undefined;
  const lanes = new Map<string, Lane>();
  const runs = new Map<string, { flowId: string; stop: AbortController; ended: Promise<void> }>();
  const scheduler = createScheduler(clock, (key) => {
    const found = findTrigger(key);
    // One that comes while flows are paused is missed, as it is while the app is closed
    if (found && !pause) fire(found.flow, found.trigger, { event: { name: SCHEDULED, payload: scheduledEvent(clock.now()) }, chain: [] });
  });

  const runTools: RunTools = {
    ...tools,
    async gate(signal) {
      while (pause) {
        const { promise } = pause;
        await untilStopped(signal, () => promise);
      }
    },
  };

  const keyOf = (flow: RunnableFlow, trigger: FlowTrigger): string => JSON.stringify([flow.id, trigger.id]);

  function findTrigger(key: string): { flow: RunnableFlow; trigger: FlowTrigger } | undefined {
    const [flowId, triggerId] = JSON.parse(key) as [string, string];
    const flow = flows.get(flowId);
    const trigger = flow?.triggers.find(({ id }) => id === triggerId);
    return flow && trigger && { flow, trigger };
  }

  function start(flow: RunnableFlow, trigger: FlowTrigger, { event, chain }: Fired): { id: string; ended: Promise<void> } {
    const stop = new AbortController();
    const { id, ended } = chainOf.run([...chain, flow.label], () => startRun(flow, trigger, event, runTools, stop.signal));
    const settled = ended
      .then(
        () => {},
        (error: unknown) => {
          if (!stop.signal.aborted) warn(`"${flow.label}" failed: ${errorMessage(error)}`, { error, flowId: flow.id, runId: id });
        },
      )
      .finally(() => runs.delete(id));
    runs.set(id, { flowId: flow.id, stop, ended: settled });
    return { id, ended: settled };
  }

  /** Starts a trigger's steps, or has the event wait for the run that is going on */
  function fire(flow: RunnableFlow, trigger: FlowTrigger, fired: Fired): void {
    const key = keyOf(flow, trigger);
    const lane = lanes.get(key) ?? { running: 0, waiting: [] };
    lanes.set(key, lane);
    const { overlap = 'queue' } = trigger;
    if (lane.running > 0 && overlap === 'skip') return;
    if ((overlap === 'queue' ? lane.waiting.length : lane.running) >= MOST) {
      warn(`"${flow.label}" is ${MOST} events behind, and missed one`, { flowId: flow.id, event: fired.event.name });
      return;
    }
    if (lane.running > 0 && overlap === 'queue') {
      lane.waiting.push(fired);
      return;
    }
    lane.running++;
    void start(flow, trigger, fired).ended.then(() => {
      lane.running--;
      const now = findTrigger(key);
      const next = now && !isClosed ? lane.waiting.shift() : undefined;
      if (now && next) fire(now.flow, now.trigger, next);
      else if (lane.running === 0) lanes.delete(key);
    });
  }

  function stopRuns(isMine: (flowId: string) => boolean): Promise<void>[] {
    const mine = [...runs.values()].filter(({ flowId }) => isMine(flowId));
    for (const { stop } of mine) stop.abort(new Error('The run was stopped'));
    return mine.map(({ ended }) => ended);
  }

  return {
    setFlows(next) {
      flows = new Map(next.map((flow) => [flow.id, flow]));
      for (const [key, lane] of lanes) if (!findTrigger(key)) lane.waiting = [];
      const schedules = next.flatMap((flow) =>
        flow.triggers.flatMap((trigger) => ('schedule' in trigger.on ? [[keyOf(flow, trigger), trigger.on.schedule] as const] : [])),
      );
      if (!isClosed) scheduler.set(new Map(schedules));
    },
    emit(event, only) {
      if (isClosed) return;
      const chain = chainOf.getStore() ?? [];
      if (chain.length >= LONGEST_CHAIN) {
        const inChain = [...new Set(chain)].join(', ');
        warn(`Flows started each other ${LONGEST_CHAIN} times over, and "${event.name}" starts no more: ${inChain}`, { event: event.name });
        return;
      }
      for (const flow of flows.values()) {
        if (only !== undefined && flow.id !== only) continue;
        for (const trigger of flow.triggers) {
          if ('event' in trigger.on && trigger.on.event === event.name) fire(flow, trigger, { event, chain });
        }
      }
    },
    runNow(flow, trigger, payload) {
      if (isClosed) throw new Error('Flows are not running');
      const name = 'event' in trigger.on ? trigger.on.event : SCHEDULED;
      return start(flow, trigger, { event: { name, payload }, chain: [] }).id;
    },
    stop(runId) {
      const run = runs.get(runId);
      run?.stop.abort(new Error('The run was stopped'));
      return run !== undefined;
    },
    stopFlow(flowId) {
      for (const [key, lane] of lanes) if ((JSON.parse(key) as [string])[0] === flowId) lane.waiting = [];
      stopRuns((id) => id === flowId);
    },
    pause() {
      if (pause) return;
      pause = Promise.withResolvers();
      onPause(true);
    },
    resume() {
      const held = pause;
      pause = undefined;
      held?.resolve();
      if (held) onPause(false);
    },
    get isPaused() {
      return pause !== undefined;
    },
    async close() {
      isClosed = true;
      scheduler.stop();
      for (const lane of lanes.values()) lane.waiting = [];
      await Promise.all(stopRuns(() => true));
    },
  };
}
