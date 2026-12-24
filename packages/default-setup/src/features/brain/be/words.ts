// The words `src/content/flows` are written in
export type Step =
  | { type: 'action'; action: string; label?: string; map?: Record<string, string> }
  | { type: 'branch'; branches: { if: string; steps: Step[] }[]; else?: Step[] }
  | { type: 'subflow'; flow: string }
  | { type: 'kill' };

/** Steps one after the other. Those of one event run beside each other */
export type Track = Step[];
export interface Listener {
  event: string;
  tracks: Track[];
}
export type FlowDSL = Record<string, Listener[]>;

export const START = 'flow.entry';

export const on = (event: string, tracks: Track[], _label?: string): Listener => ({ event, tracks });
export const entry = (...tracks: Track[]): Listener => on(START, tracks);
export const action = (name: string, more: { label?: string; map?: Record<string, string> } = {}): Step => ({
  type: 'action',
  action: name,
  ...more,
});
export const branch = (branches: { if: string; steps: Step[] }[], otherwise?: Step[], _label?: string): Step => ({
  type: 'branch',
  branches,
  ...(otherwise && { else: otherwise }),
});
export const subflow = (flow: string): Step => ({ type: 'subflow', flow });
/** Ends the flow it is in */
export const kill = (): Step => ({ type: 'kill' });
