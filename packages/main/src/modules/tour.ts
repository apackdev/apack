// The tour of somebody new: this app once more, in a process beside this one, which drives itself over made-up work
// (`AppEnvironment.isTour`). What it keeps is in a folder that is made for it here, and deleted once it is closed.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { App, BrowserWindow } from 'electron';
import { answerWhileWorking, processWork } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { windowsAppear } from '../app-window.ts';
import { onAsk } from '../ipc.ts';
import { argumentsWithoutLink } from './app-links.ts';

/** What the app says to its tour: that the person asked for it again */
const COME = 'come';
/** What the tour says once its window is there, and when the person asks for it in there */
const HERE = 'here';
const AGAIN = 'again';

/** How much is kept of what a tour writes to its log, which is all there is to say why one didn't start */
const LAST_WORDS = 2_000;

/** How long a tour that is to quit may do nothing. It has as good as nothing to write, and its app waits for it */
const STUCK_MS = 10_000;

type OpenMainWindow = () => Promise<BrowserWindow>;

/** The end a tour has of its channel with the app it was opened from. One that a test started has no such app */
type Opener = Pick<NodeJS.Process, 'connected' | 'on' | 'send'>;

/** A tour that was opened */
interface Tour {
  /** Settles once its window is there or it was told to quit, and rejects where it ended before */
  readonly here: Promise<void>;
  /** Settles once it is over and its folder deleted, with whether the person wants to see it again */
  readonly over: Promise<boolean>;
  /** Brings it to the front */
  come(): void;
  /** Has it quit */
  end(): void;
}

/**
 * Opens the tour for the windows that ask, one at a time. Whoever closes it is back in the app they opened it from, and an
 * app that quits ends its tour first.
 */
export function offerTour(app: App, openMainWindow: OpenMainWindow): void {
  let tour: Tour | undefined;
  let isQuitting = false;

  const open = (): Tour => {
    const opened = (tour = openTour(app.getPath('temp')));
    void opened.over.then((isWantedAgain) => {
      tour = undefined;
      if (isQuitting) return;
      if (isWantedAgain) open();
      else void bringForward(app, openMainWindow);
    });
    return opened;
  };
  onAsk('tour:open', () => {
    tour?.come();
    return (tour ?? open()).here;
  });

  app.on('before-quit', (event) => {
    if (!tour) return;
    event.preventDefault();
    isQuitting = true;
    tour.end();
    void tour.over.then(() => app.quit());
  });
}

/** Runs this process as the tour, which ends with the app it was opened from. That one may go before this one is up */
export async function runAsTour(app: App, openMainWindow: OpenMainWindow, opener: Opener = process): Promise<void> {
  // Nobody was here to hear of it, and nothing runs yet that has to be closed
  if (opener.connected === false) return app.exit();
  opener.on('disconnect', () => app.quit());
  opener.on('message', (said) => {
    if (said === COME) void bringForward(app, openMainWindow);
  });
  // By a callback, or what can't be said to an app that has gone since is an error, and this one is quitting by then
  const tell = (said: string) => void opener.send?.(said, () => {});
  // It has changed the work it goes over, so another one takes its place
  onAsk('tour:open', () => tell(AGAIN));
  await bringForward(app, openMainWindow);
  tell(HERE);
}

/** Puts the main window in front of whatever the person is in, which a window alone can't where that is another app */
async function bringForward(app: App, openMainWindow: OpenMainWindow): Promise<void> {
  try {
    await openMainWindow();
    if (windowsAppear()) app.focus({ steal: true });
  } catch (error) {
    console.error('[tour] The window could not be opened:', error);
  }
}

/** Starts this app over a folder of its own in `temp` */
function openTour(temp: string): Tour {
  // Git says where a project really is, and macOS has its temporary folder behind a link
  const folder = mkdtempSync(join(realpathSync(temp), 'apack-tour-'));
  const child = spawn(process.execPath, argumentsWithoutLink(), {
    env: { ...process.env, APACK_TOUR: '1', APACK_USER_DATA_DIR: folder },
    // The channel closes with this process however it ends, and the tour quits by that
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let words = '';
  child.stderr!.setEncoding('utf8').on('data', (more: string) => {
    words = (words + more).slice(-LAST_WORDS);
  });

  const ended = Promise.withResolvers<string>();
  child.once('exit', (code, signal) => ended.resolve(`it ended with ${code ?? signal}`));
  // In the place of an exit where it can't be started at all
  child.on('error', (error) => ended.resolve(errorMessage(error)));

  let isWantedAgain = false;
  const here = Promise.withResolvers<void>();
  child.on('message', (said) => {
    if (said === HERE) here.resolve();
    if (said !== AGAIN) return;
    isWantedAgain = true;
    end();
  });
  here.promise.catch(async () => console.error(`[tour] It didn't start: ${await ended.promise}\n${words}`.trim()));

  const over = ended.promise.then(async () => {
    here.reject(new Error("The tour didn't start"));
    // A helper of Chromium's may still write as its app has ended. What can't be deleted, the system clears with its folder
    const removing = rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    await removing.catch((error: unknown) => console.warn(`[tour] ${folder} could not be deleted:`, errorMessage(error)));
    return isWantedAgain;
  });

  function end(): void {
    // Whoever still waits for its window is going too
    here.resolve();
    if (child.connected) child.disconnect();
    answerWhileWorking(over, { work: processWork(child.pid), idleMs: STUCK_MS, what: 'The tour' }).catch((error: unknown) => {
      console.warn(`[tour] ${errorMessage(error)}, so it is ended`);
      child.kill('SIGKILL');
    });
  }

  return { here: here.promise, over, come: () => void child.send(COME, () => {}), end };
}
