import * as path from 'path';
import * as fs from 'fs';
import { _appDirOf, resolveAppEnvironment } from '../env/index.ts';
import { _pathSegmentProblem } from './path-segment.ts';

/** @internal Host-only: the app's stores in a data dir */
export interface _AppDataPaths {
  /** The database: the engine's entities and relations */
  database: string;
  /** The run history: every flow run's record (`services.runHistory`) */
  runHistory: string;
  /** The user's secrets (values encrypted; the data key sits beside it) */
  secretsFile: string;
  media: string;
  /** What was typed in the app's windows and isn't saved */
  drafts: string;
}

const DATA_DIRS: _AppDataPaths = {
  database: 'ears-db',
  runHistory: 'run-history',
  secretsFile: 'secrets.json',
  media: 'media',
  drafts: 'drafts',
};

/**
 * @internal Host-only: where `userDataDir` keeps the app's stores — inside `appDir`, the one directory the
 * app owns, whoever is running and however it was built. No variable chooses a layout, so the app and a tool
 * can't take the same data dir for two different ones.
 */
export function _appDataPaths(userDataDir: string): _AppDataPaths {
  const base = _appDirOf(userDataDir);
  const entries = Object.entries(DATA_DIRS).map(([key, name]) => [key, path.join(base, name)]);
  return Object.fromEntries(entries) as _AppDataPaths;
}

// === Public API ===

const getUserDataPath = (): string => resolveAppEnvironment().userDataDir;
/** @internal Host-only: the app's database location. */
export const _getDatabasePath = (): string => _resolvePath('database');
/** @internal Host-only: the run history's store. */
export const _getRunHistoryPath = (): string => _resolvePath('runHistory');
/** @internal Host-only: the file holding the user's secrets (values encrypted). */
export const _getSecretsFilePath = (): string => _resolvePath('secretsFile');
/** @internal Host-only: the app's media location. */
export const _getMediaPath = (): string => _resolvePath('media');

export const ensureDirectoryExists = (dirPath: string): void => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

/**
 * @internal Host-only: one of the app's own stores. Every key is the app's — the database, the run
 * history, the user's secrets, the media store — so a pack keeps its files in a folder of its own (`packDataDir`).
 */
export function _resolvePath(key: keyof typeof DATA_DIRS): string {
  return _appDataPaths(getUserDataPath())[key];
}

/**
 * A folder the pack keeps files of its own in, whatever it doesn't store as rows: `packDataDir(packId, 'checkpoints')`,
 * with `packId` from `#generated/ref.ts`. It may not be there yet (`ensureDirectoryExists`).
 *
 * It is the pack's alone. The folder above it is shared with the app and with Chromium, which would otherwise make a
 * folder named `Cache` one of theirs.
 */
export function packDataDir(packId: string, name: string): string {
  const problem = _pathSegmentProblem(name, 'data directory name');
  if (problem) throw new Error(`${problem} It names one directory inside the pack's own.`);
  return path.join(_appDirOf(getUserDataPath()), 'pack-data', packId, name);
}

export function createExportDir(parentDir: string, systemName: string): string {
  const now = new Date();
  const ts = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const fullPath = path.join(parentDir, `${systemName}-${ts}`);
  ensureDirectoryExists(fullPath);
  return fullPath;
}
