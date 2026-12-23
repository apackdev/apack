// The flows feature's views: the flows a window lists, and the graph of the flow it has open, each run again after
// every commit that changes it and sent to that window alone. The editor edits its own copy of the graph at once and
// takes the view's whenever none of its writes is unanswered (`fe/state.ts`).
import { flowsQueries } from './repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';

export const flowViews = {
  /** Every flow, newest first, and which one the brain runs */
  list: () => flowsQueries.list(),
  /** A flow's nodes and edges, or `null` once it's gone */
  graph: ({ flowId }: { flowId: IdOf }) => flowsQueries.graph(flowId),
};
