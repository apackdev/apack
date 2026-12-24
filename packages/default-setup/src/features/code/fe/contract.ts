// The code surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine. `#generated/state` takes it from here, and the type of every machine is worked out from
// that.
import type { SurfaceInbox } from '@apackdev/sdk/fe';
import type { CodeInboxEvent } from './inbox.ts';

export type Contract = {
  state: {
    /** The folder this window shows, whose files, repository and terminals the panels are of */
    baseDirectory: string;
  };
  inbox: SurfaceInbox<{ pack: CodeInboxEvent }>;
};
