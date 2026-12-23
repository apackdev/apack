import type { App } from 'electron';
import { publishRunningApp } from '@apackdev/host/database';
import { getAppEnvironment } from '../app-environment.ts';

/**
 * Ends this process when another app is running over the same data, and says that this one is while it runs.
 *
 * **What the lock is scoped by is the data dir, not the app's name.** Chromium's ProcessSingleton puts it there — a
 * `SingletonLock` symlink naming `<hostname>-<pid>`, beside `SingletonCookie` and `SingletonSocket` — so what decides
 * it is `app.setPath('userData')` and nothing else. Observed 2026-10-09: two apps of one name on different data dirs
 * both take it; two of different names on one data dir, and the second is refused. So four environments run side by side
 * because their dirs differ, and a profile is what lets two of one environment coexist.
 */
export function requireSingleInstance(app: App): void {
  const { env, userDataDir } = getAppEnvironment();
  if (!app.requestSingleInstanceLock()) {
    console.log(`[MAIN] Another ${env} instance is already running. Exiting.`);
    app.quit();
    process.exit(0);
  }

  // `apack db` refuses to write to a data dir an app is using. The API says so only once it has booted, and not while a
  // crashed one is being restarted, so between those moments this is the only thing that says the app is here.
  app.once('will-quit', publishRunningApp(userDataDir));
}
