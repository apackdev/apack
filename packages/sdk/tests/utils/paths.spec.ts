// Where the app keeps its stores in a data dir: inside `appDir`, the one directory it owns. There is no layout
// switch left to disagree about — the app and `apack db` read the same paths from the same function.
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  _appDataPaths,
  packDataDir,
  _getDatabasePath,
  _getMediaPath,
  _getSecretsFilePath,
  _getRunHistoryPath,
  _resolvePath,
} from '../../src/utils/paths.ts';

const saved = { nodeEnv: process.env.NODE_ENV, apackEnv: process.env.APACK_ENV, userDataDir: process.env.APACK_USER_DATA_DIR };
const dataDir = path.join(path.sep, 'tmp', 'a-data-dir');
const appDir = path.join(dataDir, 'apack');

beforeEach(() => {
  process.env.APACK_ENV = 'development';
  process.env.APACK_USER_DATA_DIR = dataDir;
});

afterEach(() => {
  for (const [key, value] of [
    ['NODE_ENV', saved.nodeEnv],
    ['APACK_ENV', saved.apackEnv],
    ['APACK_USER_DATA_DIR', saved.userDataDir],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('_appDataPaths', () => {
  it('puts every store inside the directory the app owns, not in the one Chromium shares', () => {
    expect(_appDataPaths(dataDir)).toEqual({
      database: path.join(appDir, 'ears-db'),
      runHistory: path.join(appDir, 'run-history'),
      secretsFile: path.join(appDir, 'secrets.json'),
      media: path.join(appDir, 'media'),
      drafts: path.join(appDir, 'drafts'),
    });
  });

  // A layout that forked on it would let one data dir hold two databases, which no tool could then open
  it('gives the same answer whatever NODE_ENV says', () => {
    for (const value of ['production', 'development', 'test', undefined]) {
      if (value === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = value;
      expect(_resolvePath('database'), `NODE_ENV=${value}`).toBe(path.join(appDir, 'ears-db'));
    }
  });

  it('gives every store the layout _appDataPaths does, so the app and apack db agree', () => {
    expect({
      database: _getDatabasePath(),
      runHistory: _getRunHistoryPath(),
      secretsFile: _getSecretsFilePath(),
      media: _getMediaPath(),
      drafts: _resolvePath('drafts'),
    }).toEqual(_appDataPaths(dataDir));
  });
});

describe('packDataDir', () => {
  it('gives each pack its own subtree, so two packs asking for one name get different directories', () => {
    expect(packDataDir('default-setup', 'models-cache')).toBe(path.join(appDir, 'pack-data', 'default-setup', 'models-cache'));
    expect(packDataDir('other-pack', 'models-cache')).toBe(path.join(appDir, 'pack-data', 'other-pack', 'models-cache'));
  });

  // The name arrives from a pack, and joined onto a path these shapes would resolve somewhere else
  it('refuses a name that is not one directory', () => {
    for (const name of ['../..', 'a/b', '/etc', '.hidden', '', 'x'.repeat(65), 'trailing ']) {
      expect(() => packDataDir('default-setup', name), JSON.stringify(name)).toThrow(/isn't a usable data directory name/);
    }
  });

  // Windows' reserved device names and its trailing dot/space rule. Refused on every platform on purpose: a
  // pack that works on macOS and fails at mkdir on Windows is worse than one that is told so.
  it('refuses what the filesystem reserves, on every platform', () => {
    for (const name of ['con', 'CON', 'aux', 'nul', 'com1', 'lpt9', 'trailing.']) {
      expect(() => packDataDir('default-setup', name), JSON.stringify(name)).toThrow(/reserved by the filesystem/);
    }
  });

  // The namespace puts a pack a level below every one of them
  it("cannot reach Chromium's files or the app's own stores", () => {
    for (const name of ['Cache', 'Preferences', 'packs', 'ears-db', 'secrets.json']) {
      expect(packDataDir('default-setup', name)).toBe(path.join(appDir, 'pack-data', 'default-setup', name));
    }
  });
});
