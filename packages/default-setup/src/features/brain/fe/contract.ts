// The brain surface's contract. It declares no inbox: nothing outside the feature sends it events, and its own
// system's outgoing union already reaches it. What it publishes is its state.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { EventListenerEntity } from '../be/types.ts';
import type { StepRuntimeError, RunNode, RunTree } from '@apackdev/sdk/steps';
import type { NormalizedRunNodeTree } from './run-tree.ts';

export interface BrainContext {
  flowRunNodeId?: string;
  runNodeTree?: RunTree[];
  normalizedTree?: NormalizedRunNodeTree;
  possibleEvents: EventListenerEntity[];
  flowHierarchy: Array<{ flowRunNodeId: string; label: string }>;
  pulsingEventType?: string;
  // UI state
  showLeftPanel: boolean;
  selectedStepNode?: RunNode;
  inspectEnabled: boolean;
  animationsEnabled: boolean;
  brainIsDead: boolean;
  /** Why the brain couldn't start, while it stays stopped for that reason */
  startError?: string;
  /** The root flow the running brain started with; the flows surface's root flow differing from it takes a restart */
  runningRootFlowId?: string;
  brainIsPaused: boolean;
  latestRuntimeError?: StepRuntimeError;
  runtimeErrors: StepRuntimeError[];
  // Settings
  settings?: unknown; // BrainSettings
}

export type Contract = {
  state: BrainContext;
};
