// Who ends a terminal's session, and what its holder hears when its broker is gone: over the broker the app runs.
//
// **None of it can be seen from one side alone.** The broker's own suite shows that a lease holds its sessions and that a
// client which leaves ends them where nothing does. That this app takes the lease in one process and opens its sessions in
// another is what is asked here: a hold nobody took ends every shell when the app's server restarts, and one that nobody
// lets go of leaves them running after the app has quit.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing/waiting';
import { brokerKey, findBrokerBinary, holdTerminalSessions, socketPath } from '../../src/services/terminal.ts';
import { startBrokerProcess } from '../_support/broker-process.ts';
import { afterwards, holder, isAlive, ownDataFolder, running, RUNS_SHELLS, service, title } from '../_support/terminal-service.ts';

ownDataFolder();

/** A program that says who it is for as long as it runs, and whatever it is typed */
const PROGRAM = running(`${title('$$')}; while read typed; do ${title('$typed')}; done`);

/** What the app's own process does for as long as it runs */
async function hold(): Promise<{ close(): void }> {
  const held = await holdTerminalSessions();
  afterwards(() => held.close());
  return held;
}

describe.skipIf(!RUNS_SHELLS)('who ends a session', () => {
  it('goes on when the server that opened it restarts, and the next one takes it up', async () => {
    await hold();
    const first = service();
    const before = holder();
    const session = await first.open(PROGRAM, before.listeners);
    await before.isTitled(String(session.pid));

    await first.shutdown();

    const second = service();
    expect((await second.sessions()).map(({ id }) => id)).toEqual([session.id]);
    const after = holder();
    const taken = await second.adopt(session.id, after.listeners);
    expect(taken).toMatchObject({ id: session.id, pid: session.pid, target: null, restored: false, kept: false });
    await taken!.write('still here\n');
    await after.isTitled('still here');
    // A server that goes leaves its sessions, which is not their end
    expect(before.ends, 'a session that was left was reported to have ended').toEqual([]);
  });

  it('is known with what its programs are doing by whoever takes it up', async () => {
    await hold();
    const first = service();
    const before = holder();
    const session = await first.open(
      running(`printf '\\033]7501;state=done:id=build:title=QnVpbGQ=\\033\\\\'; read rest`),
      before.listeners,
    );
    const told = await before.hears((event) => event.kind === 'programStatus' && event.record, 'The status');
    await first.shutdown();

    expect((await service().adopt(session.id, holder().listeners))?.statuses).toEqual([told]);
  });

  it('is no other session when it is one that is gone, whatever number that had', async () => {
    await hold();
    const terminals = service();
    const session = await terminals.open(PROGRAM, holder().listeners);
    // Every broker counts from one, so the next one gives this number to somebody else's shell
    const [number] = session.id.split('-');

    expect(await terminals.adopt(`${number}-12345`, holder().listeners)).toBeNull();
    expect(await terminals.adopt(number!, holder().listeners)).toBeNull();
    expect(await terminals.adopt('nonsense', holder().listeners)).toBeNull();
  });

  it('ends when the app lets go', async () => {
    const held = await hold();
    const heard = holder();
    const session = await service().open(PROGRAM, heard.listeners);

    held.close();

    await heard.hasEnded();
    await settles(() => expect(isAlive(session.pid!), 'the shell outlived the app').toBe(false));
  });

  it('goes on past the app when it was asked to, and is there for the next', async () => {
    const held = await hold();
    // Whatever becomes of this case: nothing else ends a session that is kept
    afterwards(async () => {
      const last = service();
      for (const { id } of await last.sessions()) await (await last.adopt(id, holder().listeners))?.terminate();
    });
    const first = service();
    const session = await first.open(PROGRAM, holder().listeners);
    const other = await first.open(PROGRAM, holder().listeners);
    await session.keep(true);

    // What a quit does, in either order
    await first.shutdown();
    held.close();
    await settles(() => expect(isAlive(other.pid!), 'one that nobody asked to keep was kept').toBe(false));

    const next = service();
    expect(await next.sessions()).toEqual([expect.objectContaining({ id: session.id, kept: true })]);
    const heard = holder();
    const taken = await next.adopt(session.id, heard.listeners);
    expect(taken!.kept, 'whoever takes it up is not told that a quit leaves it').toBe(true);
    await taken!.write('kept\n');
    await heard.isTitled('kept');
  });

  /** With nobody holding the broker, which is what keeps a dev run, a test and the command line from leaving shells behind */
  it('ends with the last that is connected where nobody holds it', async () => {
    const only = service();
    const session = await only.open(PROGRAM, holder().listeners);
    await only.shutdown();
    await settles(() => expect(isAlive(session.pid!), 'a client nobody held for left its shell running').toBe(false));
  });
});

/**
 * **A terminal's program dies with the broker, which owns it**, so every session is over then, and a broker that is gone
 * tells nobody. A holder that heard nothing would show its terminal as live, in front of a shell that isn't there.
 */
describe.skipIf(!RUNS_SHELLS)('when the broker is gone', () => {
  it('has every session told to be over, once, and starts another for the next one', async () => {
    const broker = await startBrokerProcess(findBrokerBinary()!, socketPath(), brokerKey());
    afterwards(() => broker.kill());
    const terminals = service();
    const first = holder();
    const second = holder();
    const session = await terminals.open(PROGRAM, first.listeners);
    await terminals.open(PROGRAM, second.listeners);

    await broker.kill();

    // Without a status: it ended because its owner did
    expect(await first.hasEnded()).toEqual({ code: null, signal: null });
    await second.hasEnded();

    // The one that died has left its address behind, which must not keep the next one from it
    const third = holder();
    const next = await terminals.open(PROGRAM, third.listeners);
    await third.isTitled(String(next.pid));
    expect(next.id, 'a session of the new broker is taken for one of the old').not.toBe(session.id);
    expect([first.ends, second.ends]).toEqual([[{ code: null, signal: null }], [{ code: null, signal: null }]]);
  });
});
