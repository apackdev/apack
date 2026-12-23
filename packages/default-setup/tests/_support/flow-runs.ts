// A flow's runs as a spec reads them: what ran within what, and how each ended.
import type { FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import type { FlowData } from '#features/flows/model/paths.ts';
import type { RunEnd, RunLog, RunnableFlow, RunTools, StepScope } from '#features/flows/run/runner.ts';

type Started = Parameters<RunLog['start']>[0];

export interface LoggedRun extends Started {
  id: string;
  state: 'running' | RunEnd;
  result?: unknown;
  error?: string;
  input?: Record<string, unknown>;
  progress?: string;
}

/** A run log in memory. `lines()` is all of it, each run and step under what it ran in */
export function runLog() {
  const entries: LoggedRun[] = [];
  const find = (id: string) => entries.find((entry) => entry.id === id)!;
  const log: RunLog = {
    start(entry) {
      const id = `run-${entries.length + 1}`;
      entries.push({ ...entry, id, state: 'running' });
      return { id };
    },
    update: (id, details) => void (find(id).state === 'running' && Object.assign(find(id), details)),
    finish: (id, end, details) => void Object.assign(find(id), { state: end, ...details }),
  };
  const lines = (parentId?: string, depth = 0): string[] =>
    entries
      .filter((entry) => entry.parentId === parentId)
      .flatMap((entry) => [`${'  '.repeat(depth)}${entry.label} ${entry.state}`, ...lines(entry.id, depth + 1)]);
  return { log, entries, lines, find, step: (id: string) => entries.find((entry) => entry.stepId === id) };
}

/** What each step of a spec's flow does, by its id. One that isn't here answers its id */
export type Does = Record<string, (data: FlowData, scope: StepScope) => unknown>;

/** What a run needs of the app, where a step's label is its id */
export const runToolsFor = (log: RunLog, does: Does = {}, flows: readonly RunnableFlow[] = []): Omit<RunTools, 'gate'> => ({
  log,
  flow: (id) => flows.find((flow) => flow.id === id),
  perform: async (step, data, scope) => (does[step.id] ?? (() => step.id))(data, scope),
  words: (step) => step.label ?? step.id,
});

/** Steps that do what their ids say */
export const steps = (...ids: string[]): FlowStep[] => ids.map((id) => ({ id, type: 'action' }));

export const trigger = (list: FlowStep[], more: Partial<FlowTrigger> = {}): FlowTrigger => ({
  id: 'start',
  on: { event: 'rang' },
  steps: list,
  ...more,
});

export const flow = (label: string, triggers: FlowTrigger[], more: Partial<FlowDocument> = {}): RunnableFlow => ({
  id: `Flow-${label}`,
  label,
  triggers,
  ...more,
});
