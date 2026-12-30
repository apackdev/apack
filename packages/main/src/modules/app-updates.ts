// A newer version of the app: looked for once as the app starts and when the person asks, told to the windows, and on a Mac
// put in the place of this one when they say so. How an app is had and installed is the command line's as well
// (`@apackdev/host/app-releases`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { dialog, type App, type BrowserWindow } from 'electron';
import {
  holdAppPlace,
  isNewerRelease,
  listAppReleases,
  pickAppRelease,
  processesOf,
  PRODUCT_NAMES,
  releasePage,
  requirementOf,
  stageRelease,
  type AppPlatform,
  type AppProcess,
  type AppRelease,
  type PublishedAppChannel,
} from '@apackdev/host/app-releases';
import type { ExclusiveLock } from '@apackdev/host/exclusive-lock';
import { replaceDir } from '@apackdev/host/replace-dir';
import type { _AppUpdate } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { getAppEnvironment } from '../app-environment.ts';
import { windowsAppear } from '../app-window.ts';
import { onAsk, onTell, tellWindow, tellWindows } from '../ipc.ts';
import { argumentsWithoutLink } from './app-links.ts';

/** The app that is kept up to date */
export interface InstalledApp {
  channel: PublishedAppChannel;
  version: string;
  /** Its bundle, on a Mac */
  bundle: string;
  /** Where its releases are listed, if not on GitHub */
  releases?: string;
}

/**
 * The app that this run keeps up to date, which is itself where it was published: no app from source or of a local build,
 * and no tour. A test names one it has made (`APACK_TEST_INSTALLED_APP`)
 */
function installedApp(app: App): InstalledApp | undefined {
  const { env, isTour } = getAppEnvironment();
  if (isTour) return undefined;
  if (env === 'test') {
    const made = process.env.APACK_TEST_INSTALLED_APP;
    return made ? (JSON.parse(made) as InstalledApp) : undefined;
  }
  if (env !== 'production' && env !== 'beta') return undefined;
  // <bundle>/Contents/MacOS/<name>
  return { channel: env, version: app.getVersion(), bundle: path.resolve(process.execPath, '../../..') };
}

/** The new version beside the app, whose place is held for it */
interface Staged {
  at: string;
  held: ExclusiveLock;
}

export interface AppUpdates {
  /** Looks for a newer version, of which the windows are told. Whatever comes in the way of that is only logged */
  look(): Promise<void>;
  /** Looks because the person asked, and says what came of it: in the main window, or where there is nothing to show there */
  lookForPerson(): Promise<void>;
}

/** Keeps the app up to date, for whoever looks for a newer version. Nothing for an app that never does */
export function offerUpdates(app: App, openMainWindow: () => Promise<BrowserWindow>): AppUpdates | undefined {
  /** The newest version there is, unless this is it, and what the windows are told of it */
  let release: AppRelease | undefined;
  let update: _AppUpdate | null = null;
  onAsk('update:get', () => update);

  const installed = installedApp(app);
  if (!installed) return undefined;
  const { channel, version, bundle } = installed;
  const product = PRODUCT_NAMES[channel];
  const executable = path.join(bundle, 'Contents', 'MacOS', product);

  let downloading: { giveUp: AbortController; over: Promise<void> } | undefined;
  let staged: Staged | undefined;
  let isRestarting = false;

  const tell = (next: _AppUpdate | null) => {
    update = next;
    tellWindows('update:changed', update);
  };
  const step = (now: _AppUpdate['step']) => tell(update && { ...update, step: now });
  const waits = { is: 'available', canInstall: process.platform === 'darwin' } as const;

  const look = async (): Promise<void> => {
    // One that the person said yes to stays the one there is, also where they did meanwhile
    if (downloading || staged) return;
    const releases = await listAppReleases({ from: installed.releases, isAnonymous: true });
    if (downloading || staged) return;
    const newest = pickAppRelease(releases, channel, { platform: process.platform as AppPlatform });
    release = newest && isNewerRelease(newest, version) ? newest : undefined;
    tell(release ? { version: release.version, current: version, page: releasePage(release), step: waits } : null);
  };

  /** Has the release beside the app, checked. Until then nothing of the app is changed, nor when this rejects */
  const stage = async (chosen: AppRelease, signal: AbortSignal): Promise<Staged> => {
    for (const changed of [path.dirname(bundle), bundle]) fs.accessSync(changed, fs.constants.W_OK);
    const requirement = await requirementOf(bundle);
    if (requirement === undefined) {
      throw new Error(
        `This copy of ${product} isn't signed, so there is nothing to hold a download to. Get the new version from its page.`,
      );
    }
    const held = holdAppPlace(bundle, `an update of ${product}`, { releaseOnSignal: false });
    try {
      let percent = 0;
      const onProgress = (part: number) => {
        const now = Math.floor(part * 100);
        if (now === percent) return;
        percent = now;
        step({ is: 'downloading', part: now / 100 });
      };
      return { at: await stageRelease({ release: chosen, channel, appPath: bundle, requirement, onProgress, signal }), held };
    } catch (error) {
      held.release();
      throw error;
    }
  };

  /** Leaves nothing of a new version that is ready, which the person doesn't want by now */
  const takeAway = (): void => {
    if (!staged) return;
    const { at, held } = staged;
    using _held = held;
    staged = undefined;
    step(waits);
    fs.rmSync(at, { recursive: true, force: true, maxRetries: 5 });
  };

  const install = async (chosen: AppRelease, signal: AbortSignal): Promise<void> => {
    step({ is: 'downloading', part: 0 });
    try {
      staged = await stage(chosen, signal);
      // The person may have given it up as the last of it was done, which nothing looked at any more
      if (signal.aborted) return takeAway();
      step({ is: 'ready' });
    } catch (error) {
      if (signal.aborted) return step(waits);
      console.error(`[update] ${product} ${chosen.version} was not installed:`, error);
      step({ is: 'failed', message: whatCameInTheWay(error, bundle) });
    }
  };
  onTell('update:install', () => {
    if (!release || !waits.canInstall || downloading || staged) return;
    const giveUp = new AbortController();
    const over = install(release, giveUp.signal).finally(() => (downloading = undefined));
    downloading = { giveUp, over };
  });
  // It may be ready by the time this is heard, which the window hadn't heard as the person gave it up
  onTell('update:cancel', () => (downloading ? downloading.giveUp.abort() : takeAway()));

  /** A copy of the app that another data folder was given to. The files under it would become those of the new version */
  const otherCopy = (): AppProcess | undefined =>
    processesOf(bundle).find(
      ({ pid, parentPid, command }) =>
        pid !== process.pid && parentPid !== process.pid && (command === executable || command.startsWith(`${executable} --`)),
    );
  onTell('update:restart', () => {
    if (!staged) return;
    const other = otherCopy();
    if (other) {
      return step({ is: 'ready', refusal: `Another copy of ${product} is running (process ${other.pid}). Quit that one first.` });
    }
    isRestarting = true;
    app.quit();
  });

  app.on('before-quit', (event) => {
    if (!downloading) return;
    event.preventDefault();
    downloading.giveUp.abort();
    void downloading.over.then(() => app.quit());
  });
  // The last there is of this process, when its windows and the backend have gone
  app.on('will-quit', () => {
    if (!staged) return;
    using _held = staged.held;
    // What starts it again runs from the bundle too, so it is started before the swap, and waits for this process to end
    if (isRestarting) app.relaunch({ execPath: executable, args: argumentsWithoutLink() });
    try {
      if (otherCopy()) fs.rmSync(staged.at, { recursive: true, force: true, maxRetries: 5 });
      else replaceDir(staged.at, bundle);
    } catch (error) {
      console.error('[update] The new version could not be put in place:', error);
      if (windowsAppear()) dialog.showErrorBox(`${product} is still ${version}`, whatCameInTheWay(error, bundle));
    }
  });

  return {
    look: () => look().catch((error: unknown) => console.warn('[update] No newer version was looked for:', errorMessage(error))),
    lookForPerson: async () => {
      try {
        await look();
        if (update) tellWindow(await openMainWindow(), 'update:open');
        else await say({ message: `${product} ${version} is the newest version.` });
      } catch (error) {
        console.error('[update] The person asked for a newer version, which failed:', error);
        await say({ type: 'error', message: "Couldn't look for a newer version", detail: errorMessage(error) });
      }
    },
  };
}

/** Says something in a box of the system's, where this run's windows appear */
async function say(box: Electron.MessageBoxOptions): Promise<void> {
  if (windowsAppear()) await dialog.showMessageBox(box);
}

/** Why an app wasn't changed, as the person is told, with what they can do. What the system says of it names a file */
function whatCameInTheWay(error: unknown, bundle: string): string {
  const { code, stderr = '' } = error as { code?: unknown; stderr?: string };
  // A disk image, or the place that macOS opens an app from which was downloaded and never moved
  if (code === 'EROFS')
    return "The app can't be changed where it is. Move it to your Applications folder, open it from there and try again.";
  if (code === 'EACCES' || code === 'EPERM') {
    return `Your account may not change ${bundle}. Get the new version from its page, and have it put there by somebody who may.`;
  }
  if (code === 'ENOSPC' || stderr.includes('No space left on device'))
    return "There isn't enough space on the disk. Make some and try again.";
  return errorMessage(error);
}
