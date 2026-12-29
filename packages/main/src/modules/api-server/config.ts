import { app } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getAppEnvironment } from '../../app-environment.ts';
import type { AppProcessEnv } from '@apackdev/sdk/utils';

// API Server Configuration
export const API_CONFIG = {
  MAX_RESTART_ATTEMPTS: 3,
  RESTART_DELAY: 2000,
  SHUTDOWN_TIMEOUT: 5000,
  SUCCESS_CHECK_DELAY: 5000,
} as const;

/**
 * Where the app's own packages are: a checkout's, or those of an installed app, which is no archive because the API runs
 * from it. The API is one of them, and installs the packs the app ships from the others.
 */
const packagesDir = (): string =>
  app.isPackaged ? path.join(process.resourcesPath, 'app', 'packages') : path.join(app.getAppPath(), 'packages');

/** The API's own directory, and the bundle in it that runs */
export const getApiPaths = () => {
  const apiPath = path.join(packagesDir(), 'server');
  return { apiPath, serverFile: path.join(apiPath, 'dist', 'server.js') };
};

// Environment Configuration
export const getEnvironment = (options: { startupId?: string; logDir?: string } = {}): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }

  // Production Electron inherits a minimal PATH missing common binary locations.
  // Windows uses "Path" not "PATH"; spread produces a case-sensitive object.
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  if (app.isPackaged && env[pathKey]) {
    const home = os.homedir();
    const extraPaths: string[] = [];

    if (process.platform === 'win32') {
      // Windows: npm global, Program Files, nvm-windows
      const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
      extraPaths.push(path.join(appData, 'npm'));
      extraPaths.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs'));
      const nvmSymlink = process.env.NVM_SYMLINK;
      if (nvmSymlink) extraPaths.unshift(nvmSymlink);
    } else {
      // macOS / Linux
      extraPaths.push('/opt/homebrew/bin', '/usr/local/bin', '/opt/homebrew/sbin', '/usr/local/sbin');

      // The coding agents' own programs may begin with `#!/usr/bin/env node`, so `node`
      // must be on PATH. When installed via nvm, node lives under
      // ~/.nvm/versions/node/vX.Y.Z/bin/ which isn't in the packaged app's PATH.
      const nvmBin = process.env.NVM_BIN;
      if (nvmBin) {
        extraPaths.unshift(nvmBin);
      } else {
        const nvmNodeDir = path.join(home, '.nvm', 'versions', 'node');
        try {
          const versions = fs
            .readdirSync(nvmNodeDir)
            .filter((e) => e.startsWith('v'))
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
          if (versions.length > 0) {
            extraPaths.unshift(path.join(nvmNodeDir, versions[0], 'bin'));
          }
        } catch {
          /* nvm not installed — skip */
        }
      }
    }

    const existing = env[pathKey]!.split(path.delimiter);
    for (const p of extraPaths) {
      if (!existing.includes(p)) existing.push(p);
    }
    env[pathKey] = existing.join(path.delimiter);
  }

  // Typed by AppProcessEnv, which is derived from APP_PROCESS_ENV_VARS: a variable added here without being
  // named there, or named there and not set here, fails the typecheck. The terminal strips that same list from
  // the shell it spawns, so this is also the list of what a user's shell must not inherit.
  const appProcessEnv: AppProcessEnv = {
    NODE_ENV: app.isPackaged ? 'production' : 'development',
    APACK_STARTUP_ID: options.startupId,
    APACK_LOG_DIR: options.logDir,
    SHIPPED_PACKS_DIR: packagesDir(),
    // Identity for the API process; resolveAppEnvironment() there reads these
    APACK_ENV: getAppEnvironment().env,
    APACK_APP_MANIFEST: app.isPackaged ? path.join(app.getAppPath(), 'build-manifest.json') : undefined,
    APACK_USER_DATA_DIR: getAppEnvironment().userDataDir,
    APACK_TOUR: getAppEnvironment().isTour ? '1' : undefined,
    // `utilityProcess.fork` runs Electron's built-in Node directly; it does not need `ELECTRON_RUN_AS_NODE=1`.
    ELECTRON_RUN_AS_NODE: undefined,
  };

  for (const [key, value] of Object.entries(appProcessEnv)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }

  // From source, packs' imports of workspace `@apackdev/*` packages resolve to workspace source and stacks map to
  // source files. Electron's `utilityProcess.fork` ignores `--conditions` in `execArgv` (verified on Electron 44),
  // so pass both via `NODE_OPTIONS` (which `withoutAppProcessEnv` strips from user shells and agent children).
  if (!app.isPackaged) {
    const tokens = (env.NODE_OPTIONS ?? '').trim().split(/\s+/).filter(Boolean);
    for (const flag of ['--conditions=@apackdev/source', '--enable-source-maps']) {
      if (!tokens.includes(flag)) tokens.push(flag);
    }
    env.NODE_OPTIONS = tokens.join(' ');
  }

  return env;
};

// Exec arguments passed to `utilityProcess.fork`.
// Note: custom `--conditions` must go through `NODE_OPTIONS` in `getEnvironment()` because Electron's
// `utilityProcess.fork` does not forward `--conditions` from `execArgv`; `--inspect` is supported here.
export const getUtilityExecArgv = (): string[] => {
  if (!app.isPackaged && process.env.ELECTRON_INSPECT === 'true') {
    return ['--inspect=127.0.0.1:0'];
  }
  return [];
};
