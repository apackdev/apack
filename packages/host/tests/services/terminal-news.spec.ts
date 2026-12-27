// When a session's holder is told what: at moments that a real broker reaches and no case could hold it to, so the broker
// here is the case's own.
import { TestClock } from '@apackdev/clock/testing';
import { describe, expect, it } from 'vitest';
import type { BrokerMsg, SessionSummary } from '@apackdev/terminal-view';
import type { ProgramStatusRecord, TerminalSession, TerminalSessionOptions } from '@apackdev/sdk/services';
import { brokerKey, socketPath, type TerminalServiceOptions } from '../../src/services/terminal.ts';
import { proven, scriptedBroker, type Answer } from '../_support/scripted-broker.ts';
import { afterwards, holder, ownDataFolder, service } from '../_support/terminal-service.ts';

const folder = ownDataFolder();

describe("when a session's holder is told of it", () => {
  /** A broker of the case's own with one session, which answers what attaches to that with `attach` */
  const startBroker = async (attach: Answer, sessions: () => SessionSummary[]): Promise<void> => {
    const broker = await scriptedBroker(
      socketPath(),
      proven(brokerKey(), (msg) => {
        if (msg.kind === 'spawn') return { kind: 'spawned', session: 1, pid: 42 };
        if (msg.kind === 'listSessions') return { kind: 'sessionsList', sessions: sessions() };
        return msg.kind === 'attach' ? attach(msg) : undefined;
      }),
    );
    afterwards(() => broker.close());
  };
  /** A session that is opened on such a broker */
  const opened = async (
    attach: Answer,
    {
      sessions = () => [],
      options,
      ...given
    }: Partial<TerminalServiceOptions> & { sessions?: () => SessionSummary[]; options?: Partial<TerminalSessionOptions> } = {},
  ): Promise<{ held: ReturnType<typeof holder>; session: TerminalSession }> => {
    await startBroker(attach, sessions);
    const held = holder();
    return { held, session: await service(given).open({ cols: 80, rows: 24, ...options }, held.listeners) };
  };
  const ATTACHED: BrokerMsg = {
    kind: 'attached',
    session: 1,
    streamId: 1,
    size: { cols: 80, rows: 24 },
    epoch: 1,
    firstActiveLine: 0,
    scrollbackLines: 0,
    foreground: null,
    statuses: [],
  };

  it('is after they have it, for one that was over before anybody could attach to it', async () => {
    const { held, session } = await opened(() => ({ kind: 'error', code: 'noSuchSession', message: 'session 1 is gone' }));
    expect(held.ends, 'told while its holder was still waiting for it').toEqual([]);

    // Nobody is left who knows how it ended
    expect(await held.hasEnded()).toEqual({ code: null, signal: null });
    await session.write('too late');
  });

  it('is after they have it, for all that came before', async () => {
    const { held } = await opened(() => [
      ATTACHED,
      { kind: 'title', title: 'soon' },
      { kind: 'exited', exitCode: 1, signal: null, survivors: [] },
    ]);
    expect(held.events).toEqual([]);
    expect(await held.hasEnded()).toEqual({ code: 1, signal: null });
    expect(held.events).toEqual([{ kind: 'title', title: 'soon' }]);
  });

  it("isn't of its recording, which the broker goes on trying to write by itself", async () => {
    const { held } = await opened(() => [
      ATTACHED,
      { kind: 'recording', state: 'failed' },
      { kind: 'recording', state: 'active' },
      { kind: 'exited', exitCode: 0, signal: null, survivors: [] },
    ]);
    expect(await held.hasEnded()).toEqual({ code: 0, signal: null });
    expect(held.events).toEqual([]);
  });

  /** What the broker's list has of the session, whose program was quicker than whoever wanted to hear it */
  const LISTED: SessionSummary = {
    id: 1,
    size: { cols: 80, rows: 24 },
    alive: true,
    kept: false,
    rewound: false,
    title: 'early',
    cwd: '/somewhere',
    pid: 42,
    foreground: null,
    createdMs: 5,
    droppedEvents: 0,
    recording: 'off',
  };
  /** That a program was done at `sinceMs`, by the clock that the session began at 5 of */
  const done = (id: string, sinceMs: number, app: string | null = null): ProgramStatusRecord => ({
    id,
    state: 'done',
    kind: null,
    progress: null,
    app,
    title: null,
    message: null,
    changed: 1,
    sinceMs,
    confirmed: 'unknown',
  });

  it('is first of all, for what came before anybody could hear it', async () => {
    const { held } = await opened(
      () => [
        { ...ATTACHED, statuses: [done('build', 6)] },
        { kind: 'title', title: 'late' },
      ],
      {
        sessions: () => [LISTED],
      },
    );
    await held.isTitled('late');
    expect(held.events).toEqual([
      { kind: 'title', title: 'early' },
      { kind: 'cwdChanged', cwd: '/somewhere' },
      { kind: 'programStatus', record: done('build', 6) },
      { kind: 'title', title: 'late' },
    ]);
  });

  // Nobody says again what a new shell has called itself by then, or that it took back the name from before it
  it.each([
    ['the name it has', 'early'],
    ['that it has none', ''],
  ])('is first of all, for one that a recording was brought back in: %s, and not what the shell before was doing', async (_, title) => {
    const { held, session } = await opened(() => ({ ...ATTACHED, statuses: [done('of the one before', 4), done('of its own', 6)] }), {
      sessions: () => [{ ...LISTED, title }],
      options: { record: folder, restore: true },
    });
    expect(session.restored).toBe(true);
    await held.hears((event) => event.kind === 'programStatus', 'What it is doing');
    expect(held.events).toEqual([
      { kind: 'title', title },
      { kind: 'cwdChanged', cwd: '/somewhere' },
      { kind: 'programStatus', record: done('of its own', 6) },
    ]);
  });

  /** A broker attaches nobody while it replays a recording, and goes on listing what its sessions are called */
  it('is with the name its shell gave itself while the recording was still being replayed', async () => {
    let isReplayed = false;
    const { held } = await opened(
      async () => {
        await new Promise((resolve) => setImmediate(resolve));
        isReplayed = true;
        return ATTACHED;
      },
      {
        sessions: () => [isReplayed ? LISTED : { ...LISTED, title: '', cwd: null }],
        options: { record: folder, restore: true },
      },
    );
    await held.hears((event) => event.kind === 'title', 'Its name');
    expect(held.events).toEqual([
      { kind: 'title', title: 'early' },
      { kind: 'cwdChanged', cwd: '/somewhere' },
    ]);
  });

  it('is never, of what programs did in one that was brought back and is over before it is listed', async () => {
    const { held } = await opened(
      () => [
        { ...ATTACHED, statuses: [done('of the one before, or its own', 4)] },
        { kind: 'exited', exitCode: 1, signal: null, survivors: [] },
      ],
      { options: { record: folder, restore: true } },
    );
    await held.hasEnded();
    expect(held.events).toEqual([]);
  });

  /** Told again, each start of the app's server would be news of what was over long ago */
  it('is never, for what whoever takes it up is given with it', async () => {
    const statuses = [done('of the one before', 4), done('of its own', 6)];
    await startBroker(
      () => [
        { ...ATTACHED, statuses },
        { kind: 'title', title: 'late' },
      ],
      () => [LISTED],
    );
    const held = holder();
    const taken = await service().adopt('1-5', held.listeners);

    expect(taken!.statuses).toEqual([done('of its own', 6)]);
    await held.isTitled('late');
    expect(held.events.map(({ kind }) => kind)).toEqual(['title', 'cwdChanged', 'title']);
  });

  it('is after a while, for a status that names a program where nobody can say what is in front', async () => {
    const record = done('', 6, 'make');
    const time = new TestClock();
    afterwards(() => time.close());
    const { held } = await opened(
      () => [
        ATTACHED,
        { kind: 'programStatus', record: { ...record, id: 'gone' } },
        { kind: 'programStatus', record },
        { kind: 'programStatusCleared', id: 'gone' },
      ],
      { clock: time.clock },
    );

    await held.hears((event) => event.kind === 'programStatusCleared', 'The end of the other one');
    expect(held.events, 'told before anybody could have looked').toEqual([{ kind: 'programStatusCleared', id: 'gone' }]);

    await time.drain();
    expect(held.events, 'one that went meanwhile was told of after it').toEqual([
      { kind: 'programStatusCleared', id: 'gone' },
      { kind: 'programStatus', record },
    ]);
  });
});
