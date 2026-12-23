import type { FlowDefinition } from '@apackdev/sdk/define';
import type { FlowEventSent } from '@apackdev/sdk/events';

export type Contract = {
  /** Something happened: starts the flows that are on and wait for it, or only `flow` */
  incoming: FlowEventSent & { flow?: string };
  asks: {
    /** Runs one trigger of a flow as it is on the screen, saved or not, as if this had just happened. Answers the run's id */
    runNow: { args: { flow: FlowDefinition; trigger: string; payload: unknown }; answer: string; refuses: { 'not-found': {} } };
    /** Ends a run where it is. Answers whether it was still going on */
    stop: { args: { run: string }; answer: boolean };
  };
};
