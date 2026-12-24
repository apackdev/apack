import type { ViewRead, WatchedElsewhere } from '../framework/views.ts';
import { services } from './app-services.ts';

/**
 * A view of the run history, to list among a feature's views:
 *
 * ```ts
 * views: { runs: historyView(({ flow }: { flow: string }) => services.runHistory.findRuns({ flowId: flow, limit: 50 })) },
 * ```
 *
 * It is read again after the history changes, and only then: what it reads of the app's own data goes stale unseen.
 */
export const historyView = <Read extends ViewRead>(read: Read): Read =>
  Object.assign(((args: never) => read(args)) as Read, {
    watch: (...watching) => services.runHistory.watch(...watching),
  } satisfies WatchedElsewhere);
