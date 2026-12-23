// The logs system's contract: what it receives, what its own children send it, what it sends its surface,
// and its context. It imports no machine: `#generated/state` takes it from here, and the type of every machine is
// worked out from that.
import type { IncomingLogEvents, LogsAsks, LogsContext, LogsInternalEvents, OutgoingLogsEvents } from './types.ts';

export type Contract = {
  context: LogsContext;
  incoming: IncomingLogEvents;
  internal: LogsInternalEvents;
  outgoing: OutgoingLogsEvents;
  asks: LogsAsks;
};
