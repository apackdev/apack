// The run history: what a run writes there as it goes, and how the screens read it back. Each view is read again as runs go on.
import type { EARS } from '@apackdev/sdk/ears';
import {
  historyView,
  services,
  type RunNode,
  type RunNodeId,
  type RunNodeStart,
  type RunStatus,
  type RunTree,
} from '@apackdev/sdk/services';
import { isTruncated } from '@apackdev/sdk/steps';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import type { RunLog } from './runner.ts';

export const historyLog: RunLog = {
  start: (entry) => services.runHistory.start(entry as RunNodeStart),
  update: (id, details) => services.runHistory.update(id as RunNodeId, details),
  finish: (id, end, details) => services.runHistory.finish(id as RunNodeId, end, details),
};

/** A run as a list shows it */
export interface RunSummary {
  id: string;
  flow: string;
  /** What the flow was called then */
  label: string;
  status: RunStatus;
  startedAt: number;
  completedAt?: number;
  /** The name of what it started on */
  event?: string;
  error?: string;
  /** Of one that another flow ran: the run it was a part of */
  within?: { id: string; label: string };
}

function summaryOf(run: RunNode): RunSummary {
  const { id, flowId = '', label, status, startedAt, completedAt, error, parentId, rootId } = run;
  const root = parentId === undefined ? undefined : services.runHistory.get(rootId);
  return {
    id,
    flow: flowId,
    label,
    status,
    startedAt,
    ...(completedAt !== undefined && { completedAt }),
    ...(run.kind === 'flow' && run.event && { event: run.event.name }),
    ...(error !== undefined && { error }),
    ...(root && { within: { id: root.id, label: root.label } }),
  };
}

const runsOf = (flow: string, limit: number): RunNode[] => services.runHistory.findRuns({ flowId: flow as EARS.EntityId, limit });

/** The newest runs: of one flow, those within a run of another included, or of all, each with what it ran in it */
export const runs = historyView(({ flow, limit }: { flow?: string; limit: number }): RunSummary[] =>
  (flow === undefined ? services.runHistory.findRuns({ roots: true, limit }) : runsOf(flow, limit)).map(summaryOf),
);

/** A run with all that ran in it, or null for one that is no longer kept */
export const run = historyView(({ id }: { id: string }): RunTree | null => services.runHistory.tree(id as RunNodeId) ?? null);

/** The newest run of each of these flows that has run, by the flow's id */
export const lastRuns = historyView(({ flows }: { flows: string[] }): Record<string, RunSummary> =>
  Object.fromEntries(flows.flatMap((flow) => runsOf(flow, 1).map((found) => [flow, summaryOf(found)]))),
);

/** How far back a trigger's last event is looked for, among the runs that others of its flow started */
const LOOKED_AT = 50;

/** What a trigger last started on, to try the flow with, or null when nothing of it is kept */
export const lastEvent = historyView(({ flow, trigger }: { flow: string; trigger: string }): unknown => {
  for (const found of runsOf(flow, LOOKED_AT)) {
    if (found.kind === 'flow' && found.triggerId === trigger && found.event) return unmarked(found.event.payload) ?? null;
  }
  return null;
});

/** A value from the history without the notes on what was too long to keep, so it is of the shape it had */
function unmarked(value: unknown): unknown {
  if (isTruncated(value)) return unmarked(value.value);
  if (Array.isArray(value)) return value.map(unmarked);
  return isPlainObject(value) ? Object.fromEntries(Object.entries(value).map(([key, held]) => [key, unmarked(held)])) : value;
}
