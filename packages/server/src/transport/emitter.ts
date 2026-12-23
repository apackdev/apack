// The app's root events (`RootEvents`): what the SDK binds as `HostRuntime.transport`, and what the link bus sends windows.
import { appendCappedLine } from '@apackdev/host/logs';
import { createRootEvents } from '@apackdev/sdk/runtime';
import type { LogEvent } from '@apackdev/sdk/logger';
import { encodeJsonSafely } from './encoder.ts';

export const rootEvents = createRootEvents();

/**
 * Writes one log event to `app-events.log`, and cannot fail the call that logged it: a throw here would also keep the
 * event from the console and from every other listener (`onLog`), which hear it after this.
 *
 * Neither half needs a guard: `encodeJsonSafely` never throws, whatever the event holds, and `appendCappedLine` swallows
 * every write error. What it can't write in full is still a log line, with what is known to be plain text and what went
 * wrong: the frame the link sends for such a message would be nonsense in a file that something else parses. The encoder
 * reports a cut through this same logger, which ends there: that report's meta is an id and a reason.
 */
rootEvents.onLog((event: LogEvent) => {
  const logDir = process.env.APACK_LOG_DIR;
  if (!logDir) return;
  const timestamp = new Date().toISOString();
  const startupId = process.env.APACK_STARTUP_ID;
  const line = encodeJsonSafely({ timestamp, startupId, ...event }, (reason) => ({
    timestamp,
    startupId,
    level: event.level,
    source: event.source,
    message: event.message,
    unserialisable: reason,
  }));
  appendCappedLine(logDir, 'app-events.log', `${line}\n`);
});
