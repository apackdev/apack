// What a user's shell does not inherit from this app.
//
// The app's identity reaches every process it starts: `@app/main` sets `APP_PROCESS_ENV_VARS` when it spawns the
// API, the API starts the broker, and the broker spawns the shells. A shell that inherits `ELECTRON_RUN_AS_NODE=1`
// breaks any Electron app the user launches from it; one that inherits `APACK_USER_DATA_DIR` or
// `SHIPPED_PACKS_DIR` tells anything they run where the app's data is.
//
// It is checked here because the spawn is here: the broker's environment is its shells'.
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@apackdev/terminal-view';
import { APP_PROCESS_ENV_VARS } from '@apackdev/sdk/utils';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { brokerEnvironment, findBrokerBinary, packagedBrokerBinary, socketPath } from '../../src/services/terminal.ts';

/** Every variable the app sets on the API's process, as if this were that process */
const asTheApiProcess = (): NodeJS.ProcessEnv => ({
  PATH: '/usr/bin:/bin',
  HOME: '/Users/someone',
  NODE_OPTIONS: '--conditions=@apackdev/source',
  LD_PRELOAD: '/tmp/anything.so',
  ...Object.fromEntries(APP_PROCESS_ENV_VARS.map((name) => [name, `the-app-set-${name}`])),
});

describe("what the broker's shells inherit", () => {
  it('keeps none of the variables the app set on its own process', () => {
    const shell = brokerEnvironment(asTheApiProcess());

    // Derived, so a variable added to the construction that sets them is stripped without anyone adding it here
    for (const name of APP_PROCESS_ENV_VARS) {
      expect(shell[name], `${name} reached the user's shell`).toBeUndefined();
    }
  });

  it('keeps no dynamic-loader variable, whoever set it', () => {
    const shell = brokerEnvironment(asTheApiProcess());

    // `NODE_OPTIONS` is one this repo sets itself for a source run: a user's shell inheriting
    // `--conditions=@apackdev/source` is a development setup leaking onto their machine
    expect(shell.NODE_OPTIONS).toBeUndefined();
    expect(shell.LD_PRELOAD).toBeUndefined();
  });

  it("keeps the user's own environment, which is the whole point of inheriting one", () => {
    const shell = brokerEnvironment(asTheApiProcess());

    expect(shell.PATH).toBe('/usr/bin:/bin');
    expect(shell.HOME).toBe('/Users/someone');
  });

  it('says what terminal this is, rather than letting the shell inherit an answer', () => {
    // An app that was started from a terminal has what that one says of itself. `TERM` is the broker's to say, which
    // the case of what a session runs in reads off a running one (`terminal-session.spec.ts`)
    const inherited = brokerEnvironment({ ...asTheApiProcess(), TERM_PROGRAM: 'another', COLORTERM: '' });

    expect(inherited.TERM_PROGRAM).toBe('apack');
    expect(inherited.COLORTERM).toBe('truecolor');
  });

  it('strips every name the list holds, so the list is not describing nothing', () => {
    // A population check over the declaration itself: a rule derived from an empty list passes every case
    // above while protecting nothing
    expect(APP_PROCESS_ENV_VARS.length).toBeGreaterThan(5);
    expect(APP_PROCESS_ENV_VARS).toContain('ELECTRON_RUN_AS_NODE');
    expect(APP_PROCESS_ENV_VARS).toContain('APACK_USER_DATA_DIR');
  });
});

// Where the broker listens, which is **a name and not a path**, and spelled differently on each platform.
//
// A Unix socket address holds 104 bytes on macOS, so a data dir under a long home directory or a synced
// folder cannot be one — which is why the name is derived from a hash rather than carrying the dir. And
// Windows has no Unix socket in this transport at all: a filesystem path there is refused outright
// (*expected a named pipe path*).
describe('where the broker listens', () => {
  // Long enough to make the point about the 104-byte limit, and **not a platform data dir**: naming one
  // here would be this repo deriving an app path outside `@apackdev/sdk/utils`. What `socketPath` takes is any string;
  // what it must not do is put it in the address.
  const DATA_DIR = '/Users/someone/a-deeply-nested-synced-folder/apack/profiles/.ephemeral/12345-abcdefghij';

  it('is a named pipe on Windows, where a path is refused', () => {
    const socket = socketPath('win32', DATA_DIR);

    expect(socket.startsWith('\\\\.\\pipe\\apack-terminal-')).toBe(true);
    expect(socket).not.toContain('/');
  });

  it('is one pipe per data dir, because the namespace is the whole machine', () => {
    expect(socketPath('win32', DATA_DIR)).toBe(socketPath('win32', DATA_DIR));
    expect(socketPath('win32', DATA_DIR)).not.toBe(socketPath('win32', `${DATA_DIR}-other`));
  });

  it('fits a Unix socket address on POSIX, whatever the data dir is called', () => {
    const socket = socketPath('darwin', DATA_DIR);

    // The limit is the address structure's, not the filesystem's, so a `mkdir` being happy says nothing
    expect(Buffer.byteLength(socket)).toBeLessThanOrEqual(100);
    expect(socket).toContain('apack-term-');
  });

  it('gives two data dirs two sockets on POSIX too', () => {
    expect(socketPath('darwin', DATA_DIR)).not.toBe(socketPath('darwin', `${DATA_DIR}-other`));
  });

  /**
   * A broker goes on running for as long as a session that was kept does, through an update of the app too. One that speaks
   * another version would answer the new app nothing, or what it can't read, for as long as it holds the address
   */
  it('is an address of its own for each version of the protocol', () => {
    expect(path.basename(socketPath('darwin', DATA_DIR))).toBe(`broker-${PROTOCOL_VERSION}.sock`);
    expect(socketPath('win32', DATA_DIR)).toMatch(new RegExp(`-${PROTOCOL_VERSION}$`));
  });
});

/**
 * **Where the binary comes from, which is the package and not a path.** A package that answers for its own
 * binary cannot be wrong about its name, which carries `.exe` on Windows, nor about which commit's build it is,
 * since `@apackdev/terminal` answers the path in the platform package the lockfile pins beside it.
 */
describe('where the broker binary comes from', () => {
  // Whoever names a build of their own runs these specs on it, and a local checkout's package holds none to compare
  it.skipIf(process.env.APACK_TERMINAL_BINARY)('is the build @apackdev/terminal installed', () => {
    const shipped = packagedBrokerBinary();
    expect(shipped, 'no broker is installed for this platform: `npm ci`').toBeTruthy();

    expect(findBrokerBinary()).toBe(shipped);
  });

  /**
   * The override, which is how a contributor runs a build of their own — a debug broker, with its
   * assertions and its symbols. It refuses a path that is not there rather than falling through, because a
   * named binary that has gone is a mistake to report and not a reason to run a different one.
   */
  it('takes a build named outright, and refuses one that is not there', () => {
    const named = path.join(os.tmpdir(), `apack-broker-${process.pid}`);
    fs.writeFileSync(named, '');
    try {
      process.env.APACK_TERMINAL_BINARY = named;
      expect(findBrokerBinary()).toBe(named);

      process.env.APACK_TERMINAL_BINARY = `${named}-gone`;
      expect(() => findBrokerBinary()).toThrow(/does not exist/);
    } finally {
      delete process.env.APACK_TERMINAL_BINARY;
      fs.rmSync(named, { force: true });
    }
  });
});
