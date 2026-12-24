// What asking for the sessions costs when no broker is running.
//
// **A broker that isn't running has no sessions, and asking must not be what starts one.** The terminals' feature asks at
// every launch and after every reset, to end shells that a previous run left and no terminal took up. An app in which
// nobody opens a terminal would otherwise start a broker each time, to be told that it holds nothing.
import { describe, expect, it } from 'vitest';
import { brokerKey, findBrokerBinary, socketPath } from '../../src/services/terminal.ts';
import { isListening, startBrokerProcess } from '../_support/broker-process.ts';
import { afterwards, holder, ownDataFolder, running, RUNS_SHELLS, service } from '../_support/terminal-service.ts';

ownDataFolder();

describe.skipIf(!RUNS_SHELLS)('asking what sessions are running', () => {
  it('answers none, and starts no broker, where none is running', async () => {
    const terminals = service();

    expect(await terminals.sessions()).toEqual([]);
    expect(await isListening(socketPath()), 'a broker was started to be asked what it holds').toBe(false);
    // And asking again is the same answer, not a start that was put off
    expect(await terminals.sessions()).toEqual([]);
    expect(await isListening(socketPath())).toBe(false);
  });

  it('asks the broker that is running, and goes on using it', async () => {
    const broker = await startBrokerProcess(findBrokerBinary()!, socketPath(), brokerKey());
    afterwards(() => broker.kill());
    const terminals = service();
    expect(await terminals.sessions()).toEqual([]);

    const session = await terminals.open(running('read rest'), holder().listeners);
    expect((await terminals.sessions()).map(({ id }) => id)).toEqual([session.id]);
  });

  it('starts one for a session, having found none to ask', async () => {
    const terminals = service();
    expect(await terminals.sessions()).toEqual([]);

    const session = await terminals.open(running('read rest'), holder().listeners);
    expect((await terminals.sessions()).map(({ id }) => id)).toEqual([session.id]);
  });
});
