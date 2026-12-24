// How the app comes to its broker (`src/broker/connection.ts`), against the binary the app runs. What a broker has to do
// wrong for a case, a script or a server of the case's own does.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomNonce32 } from '@apackdev/terminal-view';
import { settles } from '@apackdev/sdk/testing/waiting';
import { findBroker, holdBrokerSessions, reachBroker, type BrokerConnection } from '../../src/broker/connection.ts';
import { findBrokerBinary } from '../../src/services/terminal.ts';
import { isListening, startBrokerProcess } from '../_support/broker-process.ts';
import { greeting, scriptedBroker, type Answer } from '../_support/scripted-broker.ts';

// Asked for the way the app asks. Empty rather than absent, so the cases that need it don't run without one
const BINARY = findBrokerBinary() ?? '';

let ends: Array<() => unknown> = [];
afterEach(async () => {
  for (const end of ends.reverse()) await end();
  ends = [];
});

/** A folder of the case's own, and the address of its broker */
function place(): { directory: string; socket: string } {
  const directory = mkdtempSync(path.join(tmpdir(), 'broker-'));
  ends.push(() => rmSync(directory, { recursive: true, force: true }));
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\apack-${path.basename(directory)}` : path.join(directory, 'b.sock');
  return { directory, socket };
}

/** Left when the case is over, which ends a broker that nobody else is connected to */
const held = (connection: BrokerConnection): BrokerConnection => {
  ends.push(() => connection.client.close());
  return connection;
};

/** Signal 0 asks after a process and leaves it alone */
const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(!BINARY)('coming to the broker', () => {
  it('starts one with the key, and each shows the other that it has it', async () => {
    const { socket } = place();
    expect(await findBroker({ socket, key: 'the-key' }), 'one was there before').toBeUndefined();

    const { client } = held(await reachBroker({ binary: BINARY, socket, key: 'the-key' }));
    expect(await client.listSessions()).toEqual([]);

    const again = await findBroker({ socket, key: 'the-key' });
    expect(again && (await held(again).client.listSessions())).toEqual([]);
    await expect(findBroker({ socket }), 'it took a client without the key').rejects.toThrow(/asks for a key/);
    await expect(findBroker({ socket, key: 'another-key' })).rejects.toThrow(/couldn't prove/);
  });

  it('comes to one broker when two find none', async () => {
    const { socket } = place();
    const reach = async () => held(await reachBroker({ binary: BINARY, socket, key: 'the-key' })).client;
    const [first, second] = await Promise.all([reach(), reach()]);

    expect([(await first.metrics()).connections, (await second.metrics()).connections], 'each has a broker of its own').toEqual([2, 2]);
  });

  /**
   * **Another account's process at the broker's address is refused before it is told anything**: on Windows the address is
   * a pipe's name, which any account can take first, and this app's broker then finds it taken and ends.
   */
  it('refuses a broker started without the key, for a session and for the hold', async () => {
    const { socket } = place();
    const keyless = await startBrokerProcess(BINARY, socket);
    ends.push(() => keyless.kill());
    // It would end with the first connection that leaves it
    held((await findBroker({ socket }))!);

    const why = /couldn't prove that it's apack's terminal broker/;
    await expect(reachBroker({ binary: BINARY, socket, key: 'the-key' })).rejects.toThrow(why);
    await expect(holdBrokerSessions({ binary: BINARY, socket, key: 'the-key' })).rejects.toThrow(why);
  });

  it('leaves a broker that nobody holds to end by itself', async () => {
    const { socket } = place();
    const { client } = await reachBroker({ binary: BINARY, socket });
    client.close();
    await settles(async () => expect(await isListening(socket), 'the broker went on running').toBe(false));
  });
});

describe("something else at the broker's address", () => {
  /** What answers there, and the broker the app looks for, which is never started since something is there already */
  const impostor = async (answer: Answer) => {
    const { socket } = place();
    const other = await scriptedBroker(socket, answer);
    ends.push(() => other.close());
    return { other, broker: { binary: 'none', socket, key: 'the-key' } };
  };

  it('is sent the greeting and nothing more when it asks for no proof', async () => {
    const { other, broker } = await impostor(() => greeting(false));

    await expect(reachBroker(broker)).rejects.toThrow(/couldn't prove/);

    expect(other.sent).toEqual(['HELLO']);
    await settles(() => expect(other.connections(), 'a connection to it was left open').toBe(0));
  });

  it('is sent nothing past the proof when it knows the protocol and not the key', async () => {
    const { other, broker } = await impostor((msg) =>
      msg.kind === 'hello' ? greeting(true) : { kind: 'authOk', serverHmac: randomNonce32() },
    );

    await expect(reachBroker(broker)).rejects.toThrow(/couldn't prove/);

    expect(other.sent).toEqual(['HELLO', 'AUTH_PROOF']);
    await settles(() => expect(other.connections()).toBe(0));
  });

  it('is given up on when it takes the connection and says nothing', async () => {
    const { other, broker } = await impostor(() => undefined);

    await expect(reachBroker({ ...broker, startMs: 300 })).rejects.toThrow(/didn't answer within 0\.3 s/);

    await settles(() => expect(other.connections()).toBe(0));
  });
});

/**
 * A program started in place of the broker: `lines` of shell, which may add to the file `$said` for the case to read. A shell
 * is there within milliseconds, also on a machine so busy that Node takes longer to start than a broker is waited for.
 */
function brokerThat(...lines: string[]) {
  const { directory, socket } = place();
  const [binary, file] = ['broker', 'said'].map((name) => path.join(directory, name));
  writeFileSync(file, '');
  writeFileSync(binary, ['#!/bin/sh', `said='${file}'`, ...lines, ''].join('\n'));
  chmodSync(binary, 0o755);
  return { broker: { binary, socket }, said: () => readFileSync(file, 'utf8') };
}

// The program is a script with a shebang, which Windows doesn't start
describe.skipIf(process.platform === 'win32')('a broker that does not come up', () => {
  it('is given up on when it never listens, and ended', async () => {
    const { broker } = brokerThat('exec sleep 600');
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    ends.push(() => warned.mockRestore());

    await expect(reachBroker({ ...broker, startMs: 300 })).rejects.toThrow(/didn't answer within 0\.3 s/);

    // Nobody has a handle on it any more, and left running it could still take the address. It may not have come to a line of
    // its own by then, so which process it was the app has to say
    const [, pid] =
      warned.mock.calls
        .flat()
        .join(' ')
        .match(/started as (\d+) never answered, and was ended/) ?? [];
    expect(pid, 'nothing was ended').toBeDefined();
    await settles(() => {
      if (isAlive(Number(pid))) throw new Error(`the broker (${pid}) is still running`);
    });
  });

  it('is told of in its own words when it ends, and not started again', async () => {
    const { broker, said } = brokerThat('printf x >> "$said"', 'echo "no socket for me" >&2', 'exit 7');

    await expect(reachBroker(broker)).rejects.toThrow('The terminal broker ended (status 7): no socket for me');
    expect(said()).toBe('x');
  });

  it('is told of when there is no such program', async () => {
    const { directory, socket } = place();
    await expect(reachBroker({ binary: path.join(directory, 'none'), socket })).rejects.toThrow(/couldn't be started \(.*ENOENT/);
  });

  it('is started again when another one had the address and has left it', async () => {
    // 3 is what the second of two brokers ends with, and 0 what one does that somebody else found and left
    const { broker, said } = brokerThat('printf x >> "$said"', 'case $(cat "$said") in x) exit 3;; xx) exit 0;; *) exit 9;; esac');

    await expect(reachBroker(broker)).rejects.toThrow('The terminal broker ended (status 9)');
    expect(said()).toBe('xxx');
  });
});
