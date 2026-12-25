import type { FlowDefinition } from '@apackdev/sdk/define';
import type { FlowEventSent } from '@apackdev/sdk/events';

export type Contract = {
  incoming:
    /** Something happened: starts the flows that are on and wait for it, or only `flow` */
    | (FlowEventSent & { flow?: string })
    /** Something to tell the person, by a step of a run or by a script that is in none */
    | { type: 'NOTICE'; title: string; text: string; run?: string };
  asks: {
    /** Runs one trigger of a flow as it is on the screen, saved or not, as if this had just happened. Answers the run's id */
    runNow: { args: { flow: FlowDefinition; trigger: string; payload: unknown }; answer: string; refuses: { 'not-found': {} } };
    /** Ends a run where it is. Answers whether it was still going on */
    stop: { args: { run: string }; answer: boolean };
    /** The person looked at a run or, with none named, at the list of them: what came from it needs them no longer */
    seen: { args: { run?: string }; answer: null };
  };
};
