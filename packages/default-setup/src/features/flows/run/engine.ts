// What starts flows: events, schedules and a person. It holds the runs that are going on and what waits for them, and
// nothing of a run that ended.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FlowTrigger } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { SCHEDULED } from '../model/catalog.ts';
import { scheduledEvent } from '../model/schedule.ts';
import { startRun, untilStopped, type FlowEvent, type RunnableFlow, type RunTools } from './runner.ts';
import { createScheduler, realClock, type FlowClock } from './scheduler.ts';

export interface FlowEngine {
  /**
   * Every flow there is, whenever one of them changes. Those that are on start by themselves. What waits for one that was
   * turned off is let go, and its run goes on; the runs of one that is gone end
   */
  setFlows(flows: readonly KnownFlow[]): void;
  /** Something happened: starts every flow that waits for it, or only `flow`, but nothing whose own run made it happen */
  emit(event: FlowEvent, flow?: string): void;
  /** Runs a flow as if something had happened, on or off, and answers the id of the run */
  runNow(flow: RunnableFlow, trigger: FlowTrigger, payload: unknown): string;
  /** Ends a run where it is. False for one that isn't going on */
  stop(runId: string): boolean;
  /** Paused, every run is held before its next step. What happens meanwhile waits, and a schedule that comes is missed */
  setPaused(isPaused: boolean): void;
  /** Ends every run, with what waits for them, and starts no other. Settles once they have all ended */
  close(): Promise<void>;
}

export interface FlowEngineOptions {
  tools: Omit<RunTools, 'gate' | 'flow'>;
  clock?: FlowClock;
  /** Hears what nobody waits for an answer to: a run that failed, an event that was let go */
  warn?: (message: string, details: object) => void;
  /** Hears of each run that started by itself and failed, which nobody was looking at */
  failed?: (run: FailedRun) => void;
}

export interface FailedRun {
  flow: { id: string; label: string };
  trigger: string;
  error: string;
  /** The run. One that couldn't even be started has none */
  run?: string;
}

interface KnownFlow extends RunnableFlow {
  enabled: boolean;
}

/** How many events one trigger has waiting, or going on at once. A flow slower than what starts it would fill the memory */
const MOST = 100;

/**
 * How many runs of the same trigger may follow from each other. What a run does while it goes on starts none: a flow that
 * adds a page whenever one is created adds one, and two flows that start each other run once each. What comes of a run that
 * is over can't be judged like that. It may be a call that nobody waited for, which would go round for ever, or the word of
 * a program that the run was the first to need, such as an agent's server, which works for the user from then on
 */
const MOST_IN_A_ROW = 10;

/** What the code of a run's steps belongs to, for as long as any of it runs */
interface Lineage {
  /** The triggers whose runs led to this one, by their keys, and its own last */
  readonly chain: readonly string[];
  isOver: boolean;
}

const inLineage = new AsyncLocalStorage<Lineage>();

/** An event, and the triggers whose runs led to it */
interface Fired {
  event: FlowEvent;
  chain: readonly string[];
}

/** How many runs of a trigger are going on, and what waits for them to end. A trigger has one only while it has a run */
interface Lane {
  running: number;
  waiting: Fired[];
}

export function createFlowEngine({ tools, clock = realClock, warn = () => {}, failed = () => {} }: FlowEngineOptions): FlowEngine {
  /**
   * Runs something as part of what made this engine, and of nothing that called it. So a run is not in the script whose event
   * started it, and what is left of one is refused once that is over (`DATA_REPLACING`)
   */
  const apart = AsyncLocalStorage.snapshot();
  let flows: ReadonlyMap<string, KnownFlow> = new Map();
  let isClosed = false;
  let pause: PromiseWithResolvers<void> | undefined;
  const lanes = new Map<string, Lane>();
  const runs = new Map<string, { flowId: string; stop: AbortController; ended: Promise<unknown> }>();
  const scheduler = createScheduler(clock, (key) => {
    const found = findTrigger(key);
    // One that comes while flows are paused is missed, as it is while the app is closed
    if (found && !pause) fire(found.flow, found.trigger, { event: { name: SCHEDULED, payload: scheduledEvent(clock.now()) }, chain: [] });
  });

  const runTools: RunTools = {
    ...tools,
    flow: (id) => flows.get(id),
    async gate(signal) {
      while (pause) {
        const { promise } = pause;
        await untilStopped(signal, () => promise);
      }
    },
  };

  const keyOf = (flowId: string, triggerId: string): string => JSON.stringify([flowId, triggerId]);

  /** A trigger of a flow that is on */
  function findTrigger(key: string): { flow: RunnableFlow; trigger: FlowTrigger } | undefined {
    const [flowId, triggerId] = JSON.parse(key) as [string, string];
    const flow = flows.get(flowId);
    const trigger = flow?.enabled ? flow.triggers.find(({ id }) => id === triggerId) : undefined;
    return flow && trigger && { flow, trigger };
  }

  /** Starts a run. `ended` answers why it failed, if it did */
  function start(flow: RunnableFlow, trigger: FlowTrigger, { event, chain }: Fired): { id: string; ended: Promise<string | undefined> } {
    const stop = new AbortController();
    const lineage: Lineage = { chain: [...chain, keyOf(flow.id, trigger.id)], isOver: false };
    const { id, ended } = apart(() => inLineage.run(lineage, () => startRun(flow, trigger, event, runTools, stop.signal)));
    const settled = ended
      .then(
        () => undefined,
        (error: unknown) => {
          if (stop.signal.aborted) return undefined;
          warn(`"${flow.label}" failed: ${errorMessage(error)}`, { error, flowId: flow.id, runId: id });
          return errorMessage(error);
        },
      )
      .finally(() => {
        lineage.isOver = true;
        runs.delete(id);
      });
    runs.set(id, { flowId: flow.id, stop, ended: settled });
    return { id, ended: settled };
  }

  /** A run that starts by itself, to its end. One that couldn't even be started is over, and told of */
  async function runWhole(flow: RunnableFlow, trigger: FlowTrigger, fired: Fired): Promise<void> {
    const tell = (error: string, run?: string) => failed({ flow: { id: flow.id, label: flow.label }, trigger: trigger.id, error, run });
    try {
      const { id, ended } = start(flow, trigger, fired);
      const error = await ended;
      if (error !== undefined) tell(error, id);
    } catch (error) {
      warn(`"${flow.label}" could not be started: ${errorMessage(error)}`, { error, flowId: flow.id, event: fired.event.name });
      tell(errorMessage(error));
    }
  }

  /** Starts a trigger's steps, or has the event wait for the run that is going on */
  function fire(flow: RunnableFlow, trigger: FlowTrigger, fired: Fired): void {
    const key = keyOf(flow.id, trigger.id);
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
    void runWhole(flow, trigger, fired).then(() => {
      lane.running--;
      const now = findTrigger(key);
      const next = now && !isClosed ? lane.waiting.shift() : undefined;
      if (now && next) fire(now.flow, now.trigger, next);
      else if (lane.running === 0) lanes.delete(key);
    });
  }

  /** Ends the runs of these flows, with what waits for them */
  function stopRuns(isOne: (flowId: string) => boolean): Promise<unknown>[] {
    for (const [key, lane] of lanes) if (isOne((JSON.parse(key) as [string])[0])) lane.waiting = [];
    const ended = [...runs.values()].filter(({ flowId }) => isOne(flowId));
    for (const { stop } of ended) stop.abort(new Error('The run was stopped'));
    return ended.map((run) => run.ended);
  }

  return {
    setFlows(next) {
      if (isClosed) return;
      const before = flows;
      flows = new Map(next.map((flow) => [flow.id, flow]));
      stopRuns((id) => before.has(id) && !flows.has(id));
      for (const [key, lane] of lanes) if (!findTrigger(key)) lane.waiting = [];
      const schedules = next.flatMap((flow) =>
        flow.triggers.flatMap(({ id, on }) => (flow.enabled && 'schedule' in on ? [[keyOf(flow.id, id), on.schedule] as const] : [])),
      );
      scheduler.set(new Map(schedules));
    },
    emit(event, only) {
      if (isClosed) return;
      const { chain, isOver } = inLineage.getStore() ?? { chain: [], isOver: false };
      const most = isOver ? MOST_IN_A_ROW : 1;
      for (const flow of flows.values()) {
        if (!flow.enabled || (only !== undefined && flow.id !== only)) continue;
        for (const trigger of flow.triggers) {
          if (!('event' in trigger.on) || trigger.on.event !== event.name) continue;
          const key = keyOf(flow.id, trigger.id);
          if (chain.filter((own) => own === key).length < most) fire(flow, trigger, { event, chain });
          else {
            warn(`"${flow.label}" doesn't start again on "${event.name}", which its own run led to`, {
              flowId: flow.id,
              event: event.name,
            });
          }
        }
      }
    },
    runNow(flow, trigger, payload) {
      if (isClosed) throw new Error("Flows aren't running");
      const name = 'event' in trigger.on ? trigger.on.event : SCHEDULED;
      return start(flow, trigger, { event: { name, payload, isByHand: true }, chain: [] }).id;
    },
    stop(runId) {
      const run = runs.get(runId);
      run?.stop.abort(new Error('The run was stopped'));
      return run !== undefined;
    },
    setPaused(isPaused) {
      if (isPaused) pause ??= Promise.withResolvers();
      else {
        pause?.resolve();
        pause = undefined;
      }
    },
    async close() {
      isClosed = true;
      scheduler.stop();
      await Promise.all(stopRuns(() => true));
    },
  };
}
