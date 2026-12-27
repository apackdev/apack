import type { FlowEventSent } from '@apackdev/sdk/events';

export type Contract = {
  incoming:
    /** Something happened: starts the flows that are on and wait for it, or only `flow` */
    | (FlowEventSent & { flow?: string })
    /** Something to tell the person, by a step of a run or by a script that is in none */
    | { type: 'NOTICE'; title: string; text: string; run?: string };
  asks: {
    /** Ends a run where it is. Answers whether it was still going on */
    stop: { args: { run: string }; answer: boolean };
    /** The person looked at a run or, with none named, at the list of them: what came from it needs them no longer */
    seen: { args: { run?: string }; answer: null };
  };
};
