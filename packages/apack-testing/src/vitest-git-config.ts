/**
 * A vitest setup file: git, run by a spec or by the code under test, reads no config of the machine's — no
 * `~/.gitconfig`, no `/etc/gitconfig`, nothing injected through the environment, nor who commits, which a git hook or a
 * script says there — so a spec passes or fails the same everywhere. A spec testing what git does with a user's config
 * writes one and points `GIT_CONFIG_GLOBAL` at it.
 *
 * The null device is git's documented way to skip a level, and makes a `git config --global` write fail rather than
 * reach the next test file. Every host config lists this file; a pack's gets it through `isolatedDataDir()`.
 */

// Git's own name for it, on every system: on Windows it can't open what Node calls it (`\\.\nul`)
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
const SAID_BY_THE_CALLER = /^(GIT_CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)|GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL|DATE)|EMAIL)$/;
for (const name of Object.keys(process.env)) if (SAID_BY_THE_CALLER.test(name)) delete process.env[name];

// A module, whose names are its own
export {};
