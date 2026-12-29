// The run history: what a run writes there as it goes, and how the screens read it back. Each view is read again as runs go on.
import {
  historyView,
  services,
  type FlowRunNode,
  type RunNodeId,
  type RunNodeStart,
  type RunStatus,
  type RunTree,
} from '@apackdev/sdk/services';
import type { ParamSchema } from '@apackdev/sdk/define';
import { afterCommit, untypedQuery } from '@apackdev/sdk/ears';
import { getFlowEvents } from '@apackdev/sdk/framework';
import { isPlainObject, isTruncated } from '@apackdev/sdk/utils/pure';
import { sampleOf } from '../model/shapes.ts';
import type { RunLog } from './runner.ts';

export const historyLog: RunLog = {
  start: (entry) => services.runHistory.start(entry as RunNodeStart),
  // A step's code may say how far it is within a `transact` of its own, and the history takes nothing while that is open
  update: (id, details) => afterCommit(() => services.runHistory.update(id as RunNodeId, details)),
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
  /** What it started on */
  event?: { name: string; isByHand?: true };
  error?: string;
  /** Of one that another flow ran: the run it was a part of */
  within?: { id: string; label: string };
}

function summaryOf(run: FlowRunNode): RunSummary {
  const { id, flowId = '', label, status, startedAt, completedAt, error, parentId, rootId } = run;
  const root = parentId === undefined ? undefined : services.runHistory.get(rootId);
  return {
    id,
    flow: flowId,
    label,
    status,
    startedAt,
    ...(completedAt !== undefined && { completedAt }),
    ...(run.event && { event: { name: run.event.name, ...(run.event.isByHand && { isByHand: true }) } }),
    ...(error !== undefined && { error }),
    ...(root && { within: { id: root.id, label: root.label } }),
  };
}

/** Whether the history has a run */
export const isRun = (id: string): boolean => services.runHistory.get(id as RunNodeId) !== undefined;

const runsOf = (flow: string, limit: number): FlowRunNode[] => services.runHistory.findRuns({ flowId: flow, limit });

/** The newest runs: of one flow, those within a run of another included, or of all, each with what it ran in it */
export const runs = historyView(({ flow, limit }: { flow?: string; limit: number }): RunSummary[] =>
  (flow === undefined ? services.runHistory.findRuns({ limit }) : runsOf(flow, limit)).map(summaryOf),
);

/** A run with all that ran in it, or null for one that is no longer kept */
export const run = historyView(({ id }: { id: string }): RunTree | null => services.runHistory.tree(id as RunNodeId) ?? null);

/** The newest run of each of these flows that has run, by the flow's id */
export const lastRuns = historyView(({ flows }: { flows: string[] }): Record<string, RunSummary> =>
  Object.fromEntries(flows.flatMap((flow) => runsOf(flow, 1).map((found) => [flow, summaryOf(found)]))),
);

/** How far back a trigger's last event is looked for, among the runs that others of its flow started */
const LOOKED_AT = 50;

/** What an event carries, to try a flow with, and whether it is what it carried once */
export interface EventToTry {
  payload: unknown;
  isReal: boolean;
}

/** What a trigger last started on or, when nothing of that is kept, what its event could carry. Null when nobody says what that is */
export const eventToTry = historyView(({ flow, trigger, event }: { flow: string; trigger: string; event: string }): EventToTry | null => {
  for (const { triggerId, event: started } of runsOf(flow, LOOKED_AT)) {
    if (triggerId === trigger && started?.name === event) return { payload: unmarked(started.payload) ?? null, isReal: true };
  }
  const schema = getFlowEvents().get(event);
  return schema ? { payload: eventAbout(schema), isReal: false } : null;
});

/** An event as it could be: about the row of each type it names that was changed last, with what that row says of itself */
function eventAbout(schema: ParamSchema): unknown {
  const properties = schema.properties ?? {};
  const known = Object.entries(properties).map(([name, { 'x-entity': types }]) => {
    const row =
      types
      && untypedQuery
        .ofTypes([...types])
        .orderBy('updatedAt', 'desc')
        .first();
    if (!row) return {};
    return {
      ...Object.fromEntries(Object.keys(properties).flatMap((field) => (field in row ? [[field, row[field]]] : []))),
      [name]: row.id,
    };
  });
  return Object.assign(sampleOf(schema) as object, ...known);
}

/** A value from the history without the notes on what was too long to keep, so it is of the shape it had */
function unmarked(value: unknown): unknown {
  if (isTruncated(value)) return unmarked(value.value);
  if (Array.isArray(value)) return value.map(unmarked);
  return isPlainObject(value) ? Object.fromEntries(Object.entries(value).map(([key, held]) => [key, unmarked(held)])) : value;
}
