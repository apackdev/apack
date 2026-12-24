// One run of a flow: the steps of the trigger that fired, one after the other, from what happened to its end.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { BranchStep, FlowCondition, FlowDocument, FlowStep, FlowTrigger, RunFlowStep } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { compileExpression, withLine } from '#features/scripts/run/compile.ts';
import { BY_HAND } from '../model/catalog.ts';
import { branchName, elseName } from '../model/document.ts';
import { ROOTS, type FlowData } from '../model/paths.ts';
import { resolveValue } from '../model/values.ts';
import { holds } from './conditions.ts';
import { ownCopy } from './own-copy.ts';

/** A flow as it is run: its document as it was when the run began, whatever is saved meanwhile */
export interface RunnableFlow extends FlowDocument {
  id: string;
}

/** Something that happened, for flows to start on */
export interface FlowEvent {
  name: string;
  payload: unknown;
  /** It didn't happen: a person runs the flow as if it had */
  isByHand?: true;
}

export type RunEnd = 'completed' | 'failed' | 'stopped';

/** Where a run writes what it does, as it does it: the run history, which the app shows it from */
export interface RunLog {
  start(entry: {
    kind: 'flow' | 'step';
    parentId?: string;
    label: string;
    flowId?: string;
    /** Of a flow: which of its triggers fired, and what happened */
    triggerId?: string;
    event?: FlowEvent;
    /** Of a step: which one of its flow */
    stepId?: string;
    type?: string;
  }): { id: string };
  /** Of an entry that ended, does nothing: a script may still be talking when its step is over */
  update(id: string, details: { input?: Record<string, unknown>; progress?: string }): void;
  finish(id: string, end: RunEnd, details?: { result?: unknown; error?: string }): void;
}

/** What a step that does something is given beside what it reads */
export interface StepScope {
  signal: AbortSignal;
  progress(text: string): void;
  /** Records what the step does it with, once its paths are read */
  given(input: Record<string, unknown>): void;
}

/** A step that does something, rather than holding others */
export type LeafStep = Exclude<FlowStep, BranchStep | RunFlowStep>;

/** What a run needs of the app around it */
export interface RunTools {
  log: RunLog;
  /** Any flow, on or off, as it is now */
  flow(id: string): RunnableFlow | undefined;
  perform(step: LeafStep, data: FlowData, scope: StepScope): Promise<unknown>;
  /** Waits while flows are paused */
  gate(signal: AbortSignal): Promise<void>;
  /** What a step is called */
  words(step: FlowStep): string;
}

/** How deep flows may run each other, so one that runs itself ends with an error rather than never */
const DEEPEST = 10;

/** The run whose steps are being done, by the id of the outermost, for as long as their code runs */
const goingOn = new AsyncLocalStorage<string>();

/** The run that the code which asks is a part of, if it is in one */
export const currentRun = (): string | undefined => goingOn.getStore();

interface Run {
  tools: RunTools;
  signal: AbortSignal;
  /** The flows around the one that is running, the outermost first, and this one last */
  flows: readonly string[];
}

/**
 * Starts a run, which is in the log from here. `ended` answers what the last step did, and rejects with why the run failed;
 * a run that is stopped answers at once, whatever its step is doing.
 */
export function startRun(
  flow: RunnableFlow,
  trigger: FlowTrigger,
  event: FlowEvent,
  tools: RunTools,
  signal: AbortSignal,
  within?: { parentId: string; flows: readonly string[] },
): { id: string; ended: Promise<unknown> } {
  const { id } = tools.log.start({
    kind: 'flow',
    label: flow.label,
    flowId: flow.id,
    triggerId: trigger.id,
    event,
    ...(within && { parentId: within.parentId }),
  });
  // Once it is in the log, all it does is part of what is recorded, so whatever goes wrong the run has an end
  const work = async () => {
    const data: FlowData = { event: ownCopy(event), steps: {}, last: undefined, flow: { id: flow.id, label: flow.label } };
    await takeSteps(trigger.steps, data, { tools, signal, flows: [...(within?.flows ?? []), flow.label] }, id);
    return data.last;
  };
  const ended = recorded(tools.log, id, signal, within ? work : () => goingOn.run(id, work));
  return { id, ended };
}

/** Does what an entry of the log is about, and records how it ended */
async function recorded(log: RunLog, id: string, signal: AbortSignal, work: () => Promise<unknown>): Promise<unknown> {
  try {
    const result = await work();
    log.finish(id, 'completed', { result });
    return result;
  } catch (error) {
    if (signal.aborted) log.finish(id, 'stopped');
    else log.finish(id, 'failed', { error: errorMessage(error) });
    throw error;
  }
}

async function takeSteps(steps: readonly FlowStep[], data: FlowData, run: Run, parentId: string): Promise<void> {
  for (const step of steps) {
    await run.tools.gate(run.signal);
    run.signal.throwIfAborted();
    await takeStep(step, data, run, parentId);
  }
}

async function takeStep(step: FlowStep, data: FlowData, run: Run, parentId: string): Promise<void> {
  const { log, words } = run.tools;
  const label = words(step);
  const { id } = log.start({ kind: 'step', parentId, label, stepId: step.id, type: step.type });
  try {
    const result = await recorded(log, id, run.signal, () => doStep(step, data, run, id));
    data.steps[step.id] = result;
    // After a branch, the result before is that of the last step it took
    if (step.type !== 'branch') data.last = result;
  } catch (error) {
    if (run.signal.aborted || step.onError !== 'continue') {
      throw error instanceof StepFailure || run.signal.aborted ? error : new StepFailure(label, error);
    }
    data.steps[step.id] = data.last = { error: errorMessage(error) };
  }
}

/** Why a run failed, with the step it failed at */
class StepFailure extends Error {
  constructor(label: string, cause: unknown) {
    super(`${label}: ${errorMessage(cause)}`, { cause });
  }
}

function doStep(step: FlowStep, data: FlowData, run: Run, id: string): Promise<unknown> {
  switch (step.type) {
    case 'branch':
      return takeBranch(step, data, run, id);
    case 'run-flow':
      return runFlow(step, data, run, id);
    default: {
      const { log, perform } = run.tools;
      const scope: StepScope = {
        signal: run.signal,
        progress: (progress) => log.update(id, { progress }),
        given: (input) => log.update(id, { input }),
      };
      return untilStopped(run.signal, () => perform(step, data, scope));
    }
  }
}

/** What a step does, or its end if the run is stopped first: what it answers after that is nobody's */
export async function untilStopped<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const stopped = Promise.withResolvers<never>();
  const stop = () => stopped.reject(signal.reason as Error);
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await Promise.race([work(), stopped.promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

async function takeBranch(step: BranchStep, data: FlowData, run: Run, id: string): Promise<{ taken: string | null }> {
  const taken = step.branches.findIndex((branch, index) => {
    try {
      return isMet(branch.when, data);
    } catch (error) {
      throw new Error(`${branchName(branch, index)}: ${errorMessage(error)}`, { cause: error });
    }
  });
  const branch = step.branches[taken];
  await takeSteps(branch?.steps ?? step.else ?? [], data, run, id);
  return { taken: branch ? branchName(branch, taken) : step.else ? elseName(step) : null };
}

function isMet(when: FlowCondition, data: FlowData): boolean {
  if (!('code' in when)) return holds(when, data);
  const file = 'condition.js';
  try {
    return Boolean(compileExpression(when.code, ROOTS, file)(...ROOTS.map((root) => data[root])));
  } catch (error) {
    throw withLine(error, file);
  }
}

async function runFlow(step: RunFlowStep, data: FlowData, run: Run, id: string): Promise<unknown> {
  const flow = step.flow === undefined ? undefined : run.tools.flow(step.flow);
  if (!flow) throw new Error(step.flow === undefined ? 'No flow is chosen' : 'The flow no longer exists');
  const trigger = step.trigger === undefined ? flow.triggers[0] : flow.triggers.find((own) => own.id === step.trigger);
  if (!trigger) throw new Error(`"${flow.label}" has no trigger to run`);
  if (run.flows.length >= DEEPEST) {
    throw new Error(
      `Flows can run each other up to ${DEEPEST} levels deep, and "${flow.label}" is one level more: ${run.flows.join(' → ')}`,
    );
  }
  const payload = step.event === undefined ? data.event : resolveValue(step.event, data);
  return startRun(flow, trigger, { name: BY_HAND, payload }, run.tools, run.signal, { parentId: id, flows: run.flows }).ended;
}
