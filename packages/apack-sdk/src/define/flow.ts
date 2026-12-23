// Flows: what starts one, and the steps it takes. A flow is plain data, the same whether a pack ships it or a user made it,
// so it is saved, exported and compared whole.

/**
 * What a step can read, anywhere it takes a value: `$.event.title` (what started the run), `$.steps.ask.text` (the result
 * of the step with that id), `$.last` (the result of the step before) and `$.flow.id`. A text may hold several:
 * `Hello {{ $.event.name }}`.
 */
export type FlowPath = `$.${string}`;

/** How a condition compares the value at its path with its own */
export const COMPARISONS = [
  'equals',
  'not-equals',
  'greater',
  'less',
  'at-least',
  'at-most',
  'contains',
  'not-contains',
  'starts-with',
  'ends-with',
  'matches',
  'empty',
  'not-empty',
  'missing',
] as const;

export interface FlowComparison {
  path: string;
  op: (typeof COMPARISONS)[number];
  /** What it is compared with: a value, or a path. `empty`, `not-empty` and `missing` take none */
  value?: unknown;
}

/** When a branch is taken: comparisons that all hold, or any of them, or a JavaScript expression of `event`, `steps`, `last` and `flow` */
export type FlowCondition = { all: FlowComparison[] } | { any: FlowComparison[] } | { code: string };

/** What every step has */
export interface FlowStepBase {
  /** What later steps read its result by, so it is unique in the flow and stays as it is when the label changes */
  id: string;
  /** What the editor calls it, instead of what it does */
  label?: string;
  /** Goes on with the next step when this one fails. Its result is then `{ error }` */
  onError?: 'continue';
}

/** What is handed to a script: values, or paths to them, by the names of its params */
interface WithParams {
  params?: Record<string, unknown>;
  /** What a param is instead when the path it was given holds nothing */
  fallbacks?: Record<string, unknown>;
}

/** Runs an action, by its id, or code written in the step, whose `params` are what a condition's code has */
export interface ActionStep extends FlowStepBase, WithParams {
  type: 'action';
  action?: string;
  code?: string;
}

/** Asks a model: with a prompt, by its id, or a text written in the step */
export interface ModelStep extends FlowStepBase, WithParams {
  type: 'model';
  /** `provider:model`. The app's default when absent */
  model?: string;
  prompt?: string;
  text?: string;
  /** Said to the model before the prompt */
  system?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface FlowBranch {
  label?: string;
  when: FlowCondition;
  steps: FlowStep[];
}

/** Takes the first branch whose condition holds, or `else`. The flow goes on after it either way */
export interface BranchStep extends FlowStepBase {
  type: 'branch';
  branches: FlowBranch[];
  else?: FlowStep[];
  /** What the steps of `else` are called, in place of `Otherwise` */
  elseLabel?: string;
}

/** Runs another flow, and waits for it. Its result is that of the last step it took */
export interface RunFlowStep extends FlowStepBase {
  type: 'run-flow';
  flow?: string;
  /** Which of its triggers to run the steps of. The first when absent */
  trigger?: string;
  /** What it reads as `$.event`. This run's own when absent */
  event?: unknown;
}

/** A step of a pack's own (`defineStep`), by `<pack>/<type>` */
export interface PackStep extends FlowStepBase, WithParams {
  type: `${string}/${string}`;
}

export type FlowStep = ActionStep | ModelStep | BranchStep | RunFlowStep | PackStep;

export interface FlowTrigger {
  /** Unique in the flow, among its steps' too */
  id: string;
  /** An event by name, or a schedule as a cron expression of five fields, or six with seconds first */
  on: { event: string } | { schedule: string };
  /** When it fires during a run it started: that run is waited for (`queue`), nothing happens, or both go on at once */
  overlap?: 'queue' | 'skip' | 'parallel';
  steps: FlowStep[];
}

/** What a flow is, wherever it came from */
export interface FlowDocument {
  label: string;
  description?: string;
  triggers: FlowTrigger[];
}

/** A flow that a pack ships. It is off until the user turns it on */
export interface FlowDefinition extends FlowDocument {
  /** What the pack knows it by, in lower case with dashes. Everywhere else it is `<pack>/<id>` */
  id: string;
}

/**
 * A flow to ship:
 *
 * ```ts
 * export const greet = defineFlow({
 *   id: 'greet',
 *   label: 'Greet a new thread',
 *   triggers: [
 *     {
 *       id: 'thread-created',
 *       on: { event: 'thread.created' },
 *       steps: [{ id: 'notify', type: 'action', action: 'default-setup/notify', params: { title: 'Hello {{ $.event.title }}' } }],
 *     },
 *   ],
 * });
 * ```
 */
export const defineFlow = (flow: FlowDefinition): FlowDefinition => flow;
