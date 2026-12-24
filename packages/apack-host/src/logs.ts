/**
 * The app's log files on disk, and the cap that keeps them from taking the machine with them.
 *
 * electron-log rotates its own `main.log` at 10 MB. The app writes four more beside it, `app-events.log` from the API
 * and `main.jsonl`, `renderer.jsonl` and `renderer.log` from the main process, for as long as it is ever run, so each
 * line of those goes through here.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** What one log file may reach before it is rotated, matching electron-log's own `main.log`. */
export const LOG_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Where the older generation of the log at `file` is */
export const olderLog = (file: string): string => `${file}.old`;

/**
 * Appends `line` to `<dir>/<name>`, rotating the file to `<name>.old` once it passes `maxBytes`.
 *
 * One generation is kept, as electron-log keeps one: enough to read back what led to a crash, and bounded
 * at twice the cap however long the app runs. The size is read on each append rather than remembered,
 * because two processes write into this directory and neither can see the other's writes.
 *
 * Never throws. Logging must not break the thing it is logging about.
 */
export function appendCappedLine(dir: string, name: string, line: string, maxBytes = LOG_FILE_MAX_BYTES): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) >= maxBytes) {
      // Replaces any previous generation, on every platform Node supports
      fs.renameSync(file, olderLog(file));
    }
    fs.appendFileSync(file, line);
  } catch {
    // A log that can't be written is not worth an error the user sees
  }
}
