// The end of the app's processes on a Mac. Once the app has quit, Chromium writes what it still holds of its profile, within
// 0.3 s also beside 100 busy loops. Then each of its processes waits for all of its own threads, and macOS gives those of the
// lowest priority no time while other programs keep every core busy: beside 30 loops the app stayed for 42 s, until they were
// over (2026-12-31, 10 cores). What starts it again waits for that, and the person too. Windows and Linux give every thread a
// turn now and then.
//
// So they are ended once they have nothing left to do, and no sooner. Chromium writes a zoom 10 s after it was changed and what
// a site has cached up to 20 s later, or as the app ends, and Electron has no call that has either written before. What is cut
// off is what Chromium leaves to those threads: caches of the graphics card, statistics, and what it learnt of servers in the
// last seconds. It ends its network process itself after 10 s, whatever that has still to write.
import { spawn } from 'node:child_process';
import type { App } from 'electron';

/**
 * Ends the app (`$1`) and its helpers (in `$2`, beside the app) once none of them has used processor time between two looks:
 * nothing reports that, and by then nothing of the app runs that could look itself. It looks at all of them, since the app does
 * nothing while the helper that has the cookies writes them. A pid is a helper's for as long as its parent is the app, and the
 * app's while this shell has it for a parent. A look that fails is the last.
 *
 * The looks are a second apart: with four programs writing to the disk without a pause, a quarter of that was enough.
 */
const END_ONCE_IDLE = `
  while /bin/sleep 1 && [ $(/bin/ps -o ppid= -p $$) -eq $1 ] && now=$(/bin/ps -o ppid=,pid=,time= -p $2); do
    if [ "$now" = "$before" ]; then
      echo "$now" | while read parent pid time; do [ $parent -eq $1 ] && kill -9 $pid; done
      kill -9 $1
    fi
    before=$now
  done
`;

/** Has the app's processes gone within seconds after it has quit, however busy the Mac is */
export function endSoonAfterQuit(app: App): void {
  if (process.platform !== 'darwin') return;
  app.on('quit', () => {
    const pids = app.getAppMetrics().map(({ pid }) => pid);
    const shell = spawn('/bin/sh', ['-c', END_ONCE_IDLE, 'sh', String(process.pid), pids.join()], { stdio: 'ignore' });
    shell.on('error', (error) => console.warn('[MAIN] Nothing ends the app if it is slow to go:', error));
  });
}
