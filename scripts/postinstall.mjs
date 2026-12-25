import { createRequire } from 'module';
import path from 'node:path';

const require = createRequire(import.meta.url);

/**
 * How many times the Electron binary is asked for, and how long between asks.
 *
 * **Sized from what an outage did, not from a guess about gateways.** On 2026-11-08 a `504` for
 * `electron-v44.9.3-darwin-arm64.zip` failed a strict job twice, five minutes apart, and `curl` answered 504
 * in 83ms from a developer's machine — then the artifact returned `200` about **three minutes** later. So the
 * refusal was neither instant-clearing nor permanent, and a schedule measured in seconds cannot survive one.
 *
 * **The shape is what projects hitting this converge on**: run Electron's own installer again, a handful of
 * times, with a growing pause spanning minutes — `electron/install.js` is idempotent, so asking again is the
 * whole mechanism. Pauses of 20, 40, 60 and 80 seconds are ~3m20s of patience, which covers the one outage this
 * repo has measured with room over it.
 *
 * **It is still the smaller half.** The cache in `strict-chain.yml` is what the ecosystem does
 * first and what a warm run needs none of this for. And the condition cannot be named — `electron/index.js`
 * spawns `install.js` with inherited stdio and throws one fixed message whatever happened, so a 404 for a
 * yanked version is indistinguishable from a 504 here. That is the cost of the patience: a genuinely absent
 * version takes the full schedule to report.
 */
const ASKS = 5;
const FIRST_WAIT_MS = 20_000;

/**
 * `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install` leaves the binary out, which is 180 MB, on a machine that never starts the
 * app. Electron 44 has no install script and reads no such variable, so it is asked here, where the download is. Only `1`
 * and `true` skip: a `0` that a script passes on downloads.
 */
const skip = ['1', 'true'].includes((process.env.ELECTRON_SKIP_BINARY_DOWNLOAD ?? '').toLowerCase());

let installed = !skip;
if (skip) console.log("[postinstall] ELECTRON_SKIP_BINARY_DOWNLOAD is set; leaving Electron's binary alone");
else {
  try {
    require.resolve('electron');
  } catch {
    installed = false;
  }
}

/**
 * Electron fetches its binary the first time its path is resolved, not at install. Resolve it here, once, so
 * test workers launching the app in parallel find it rather than each starting a download into one directory.
 * Absent only from an install that left devDependencies out, which launches no Electron.
 *
 * **Requiring it is what downloads it**: `electron/index.js` spawns its own `install.js` when the binary is
 * missing, so this line is the download and not a check of one. That is also why the retry is here and not
 * around a separate command — there is no separate command.
 */
if (installed) {
  for (let ask = 1; ask <= ASKS; ask += 1) {
    try {
      // A module that throws is not cached, so a later require runs `getElectronPath` again and re-downloads
      require('electron');
      break;
    } catch (error) {
      if (ask === ASKS) {
        console.error(`[postinstall] Electron's binary did not arrive in ${ASKS} asks; this is the last error`);
        throw error;
      }
      const wait = FIRST_WAIT_MS * ask;
      console.warn(
        `[postinstall] Electron's binary did not arrive (ask ${ask} of ${ASKS}): ${error instanceof Error ? error.message : String(error)}`,
      );
      console.warn(`[postinstall] asking again in ${Math.round(wait / 1000)}s`);
      await new Promise((settle) => setTimeout(settle, wait));
    }
  }
}

/**
 * The terminal broker's platform package, which npm skips without failing when its download fails: refused here, so an
 * install without it fails rather than an app without a terminal (`lib/broker-installed.mjs`)
 */
const { missingBroker } = await import('./lib/broker-installed.mjs');
const broker = missingBroker(path.resolve(import.meta.dirname, '..'));
if (broker !== undefined) throw new Error(`[postinstall] ${broker}`);
