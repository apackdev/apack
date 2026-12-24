// When a session's holder is told what: at moments that a real broker reaches and no case could hold it to, so the broker
// here is the case's own.
import { TestClock } from '@apackdev/clock/testing';
import { describe, expect, it } from 'vitest';
import type { BrokerMsg, SessionSummary } from '@apackdev/terminal-view';
import type { TerminalSession, TerminalSessionOptions } from '@apackdev/sdk/services';
import { brokerKey, socketPath, type TerminalServiceOptions } from '../../src/services/terminal.ts';
import { proven, scriptedBroker, type Answer } from '../_support/scripted-broker.ts';
import { afterwards, holder, ownDataFolder, service } from '../_support/terminal-service.ts';

const folder = ownDataFolder();

describe("when a session's holder is told of it", () => {
  /** A session of a broker of the case's own, which answers what attaches to it with `attach` */
  const opened = async (
    attach: Answer,
    {
      sessions = [],
      options,
      ...given
    }: Partial<TerminalServiceOptions> & { sessions?: SessionSummary[]; options?: Partial<TerminalSessionOptions> } = {},
  ): Promise<{ held: ReturnType<typeof holder>; session: TerminalSession }> => {
    const broker = await scriptedBroker(
      socketPath(),
      proven(brokerKey(), (msg) => {
        if (msg.kind === 'spawn') return { kind: 'spawned', session: 1, pid: 42 };
        if (msg.kind === 'listSessions') return { kind: 'sessionsList', sessions };
        return msg.kind === 'attach' ? attach(msg) : undefined;
      }),
    );
    afterwards(() => broker.close());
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
  };

  it('is first of all, for a title and a folder that came before anybody could hear them', async () => {
    const { held } = await opened(() => [ATTACHED, { kind: 'title', title: 'late' }], { sessions: [LISTED] });
    await held.isTitled('late');
    expect(held.events).toEqual([
      { kind: 'title', title: 'early' },
      { kind: 'cwdChanged', cwd: '/somewhere' },
      { kind: 'title', title: 'late' },
    ]);
  });

  it('is never, for what the shell that a recording brought back had said', async () => {
    const { held, session } = await opened(() => [ATTACHED, { kind: 'title', title: 'its own' }], {
      sessions: [LISTED],
      options: { record: folder, restore: true },
    });
    expect(session.restored).toBe(true);
    await held.isTitled('its own');
    expect(held.events).toEqual([{ kind: 'title', title: 'its own' }]);
  });

  it('is after a while, for a status that names a program where nobody can say what is in front', async () => {
    const record = {
      id: '',
      state: 'done',
      kind: null,
      progress: null,
      app: 'make',
      title: null,
      message: null,
      changed: 1,
      sinceMs: 0,
      confirmed: 'unknown',
    } as const;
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
