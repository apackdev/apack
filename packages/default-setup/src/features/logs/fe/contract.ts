// The logs surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { SurfaceInbox } from '@apackdev/sdk/fe';
import type { LogEntry } from '../be/types.ts';

export interface LogsContext {
  logs: LogEntry[];
  filter: {
    level: 'all' | 'debug' | 'info' | 'warn' | 'error';
    search: string;
  };
  settings: {
    maxLogs: number;
    excludedSources: string[];
    showAppEvents?: boolean;
  };
}

/** A log line any pack's system may hand the logs surface */
export type LogsInboxEvent = { type: 'LOG_ADDED'; log: LogEntry };

// `public`, alone among this pack's surfaces: a log line is the one thing a dependent pack has business sending,
// and the logs system doesn't send it — whoever logged it does.
export type Contract = {
  state: LogsContext;
  inbox: SurfaceInbox<{ public: LogsInboxEvent }>;
};
