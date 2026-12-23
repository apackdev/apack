// The flows surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { NavHistory, SurfaceInbox } from '@apackdev/sdk/fe';
import type { ModelCatalogEntry } from '@apackdev/sdk/models';
import type { IdOf } from '@apackdev/sdk/define';
import type { EdgeEntity } from '../be/types.ts';
import type { NodeEntity } from '../../../extensions/steps/nodes.ts';

export interface FlowsContext {
  /** A flow the user asked to open, until its graph's view reads it; what the user does next cancels it */
  pendingFlow?: { flowId: IdOf; nodeId?: string; recordHistory: boolean };

  selectedNodeId?: IdOf;
  editingNodeId?: IdOf; // Node currently being edited
  selectedFlowId?: IdOf;
  // Handle selection for click-to-connect workflow
  selectedHandle?: {
    nodeId: string;
    handleId?: string;
  };
  /**
   * The open flow as the editor shows it: its graph view's last result, with the user's edits applied at once on top
   * of it. Positions are the editor's own layout, never stored.
   */
  graph: {
    nodes: NodeEntity[];
    edges: EdgeEntity[];
    positions: Record<string, { x: number; y: number }>;
  };
  /** The models a node may name, which the flows system sends when it publishes */
  models: ModelCatalogEntry[];
  // Track temporary IDs during async creation
  tempIdMap: Record<string, string>; // tempId -> permanentId
  /** The root flow the brain runs and each flow's label, from the list view: what the breadcrumb and history read */
  rootFlowId?: IdOf;
  flowLabels: Record<string, string>;
  // Dialog bridge flags (set by context menu, consumed by watchers in flow-canvas.vue)
  showEditLabelDialog?: boolean;
  showDeleteFlowDialog?: boolean;
  canvasError?: string;
  // DSL Import state
  dslImport: {
    status: 'idle' | 'importing' | 'success' | 'error';
    errors: string[];
    importedFlowNames: string[];
  };
  // DSL Export state
  dslExport: {
    status: 'idle' | 'exporting' | 'success' | 'error';
    errors: string[];
    filePath: string;
    flowCount: number;
    /** Flows that could not be written as DSL, having no trigger to hang their steps from */
    skipped: string[];
  };
  navHistory: NavHistory<string | null>;
}

/** What the brain asks of the flows editor: to open a flow, or a node in it */
export type FlowsInboxEvent =
  | { type: 'FLOW.SELECT'; flowId: IdOf }
  | { type: 'NODE.DOUBLE_CLICK'; nodeId: string }
  | { type: 'NODE.REVEAL'; flowId: IdOf; nodeId: string };

export type Contract = {
  state: FlowsContext;
  inbox: SurfaceInbox<{ pack: FlowsInboxEvent }>;
};
