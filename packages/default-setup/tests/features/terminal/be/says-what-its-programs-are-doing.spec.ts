// What a terminal's programs say they are doing (OSC 7501) reaches every window showing it, is kept as far as
// the person has looked, and survives the API restarting.
//
// The host tells of a record that changed and of one that went, so what is held here is this feature's half: the records
// that stand, what a window is told of them, what the person has seen, and what a terminal starts from. What follows from
// a change (the repository check and the flow event) is `status-tells-the-repository-and-flows.spec.ts`.
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { startApp } from '@apackdev/tools/testing/harness';
import { terminalQueries, terminalCommands } from '#features/terminal/be/repository/index.ts';
import { newId } from '#generated/ears.ts';
import type { AttentionItem, IdOf } from '@apackdev/sdk/define';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import type { TerminalStatus } from '#features/terminal/be/types.ts';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/asks.ts';
import { aTerminal, lastTold, record, running, stopsAfterEach, WINDOW } from './_support/statuses.ts';

stopsAfterEach();

const listed = async (terminalId: string) => {
  const terminals = await answered<Array<{ id: string; statuses?: TerminalStatus[] }>>(
    running.app!.ask('terminal', 'LIST', {}, { client: WINDOW }),
  );
  return terminals.find((terminal) => terminal.id === terminalId);
};

describe("what a terminal's programs say they are doing", () => {
  it('is told to every window whole, and is in the list a window starts from', async () => {
    const { broker, terminalId, session } = await aTerminal();

    // One at a time, and what is beneath a record before the record itself
    broker.programsSay(session, [record({ id: 'build', state: 'blocked', kind: 'permission' }), record({ changed: 2 })]);
    await settles(() =>
      expect(lastTold()).toEqual({
        terminalId,
        statuses: [
          expect.objectContaining({ id: '', state: 'working', app: 'codex', seen: false }),
          expect.objectContaining({ id: 'build', state: 'blocked', kind: 'permission', seen: false }),
        ],
      }),
    );
    expect((await listed(terminalId))?.statuses?.map((status) => status.id)).toEqual(['', 'build']);

    // The last record going is told as none, and the list then carries nothing of it
    broker.programsSay(session, []);
    await settles(() => expect(lastTold()).toEqual({ terminalId, statuses: [] }));
    expect(await listed(terminalId)).not.toHaveProperty('statuses');
  });

  it('is there from the start, for a program that said it at once, and for the one that takes its place', async () => {
    const first = record({ state: 'blocked', kind: 'question' });
    const broker = recordingBroker({ saidFirst: [{ kind: 'programStatus', record: first }] });
    const app = (running.app = await startApp({ systems: ['terminal'] }));
    await app.connect();
    const { id } = await answered<{ id: string }>(app.ask('terminal', 'CREATE', { title: 'one' }, { client: WINDOW }));
    await settles(async () => expect((await listed(id))?.statuses).toEqual([{ ...first, seen: false }]));

    // One that is kept running has its new shell kept too, which the broker is asked for before the terminal has it
    await answered(app.ask('terminal', 'KEEP', { terminalId: id, kept: true }, { client: WINDOW }));
    await answered(app.ask('terminal', 'RESTART', { terminalId: id }, { client: WINDOW }));
    await settles(() => expect(broker.kept).toEqual(['broker-1', 'broker-2']));
    await settles(async () => expect((await listed(id))?.statuses).toEqual([{ ...first, seen: false }]));
  });

  it('arrives without what cannot be seen in its text', async () => {
    const { broker, session } = await aTerminal();
    // A direction override: the rest of the text reads backwards on a tab and in a notification
    broker.programsSay(session, [record({ title: 'evil‮gnp.exe', message: 'a​b⁦c' })]);
    await settles(() => expect(lastTold()?.statuses[0]).toMatchObject({ title: 'evilgnp.exe', message: 'abc' }));
  });

  it('is seen once the person has looked, in every window, until something else changes', async () => {
    const { broker, terminalId, session } = await aTerminal();
    broker.programsSay(session, [record({ state: 'done', changed: 4 })]);
    await settles(() => expect(lastTold()?.statuses[0]?.seen).toBe(false));

    await running.app!.send('terminal', { type: 'STATUS_SEEN', terminalId }, { client: WINDOW });
    await settles(() => expect(lastTold()?.statuses[0]?.seen).toBe(true));
    expect(terminalQueries.byId(terminalId as IdOf)).toMatchObject({
      statusSeenSession: session,
      statusSeenChanged: 4,
    });

    // Looking again at nothing new tells nobody
    const told = running.app!.emitted('code').filter((event) => event.type === 'terminal.STATUS').length;
    await running.app!.send('terminal', { type: 'STATUS_SEEN', terminalId }, { client: WINDOW });
    await running.app!.settle();
    expect(running.app!.emitted('code').filter((event) => event.type === 'terminal.STATUS')).toHaveLength(told);

    // What it finishes next is past what they looked at
    broker.programsSay(session, [record({ state: 'error', changed: 5 })]);
    await settles(() => expect(lastTold()?.statuses[0]).toMatchObject({ state: 'error', seen: false }));
  });

  it("is kept after its shell has gone, and not carried into the next one's", async () => {
    const { broker, terminalId, session } = await aTerminal();
    // As the host ends a session: what its programs finished is told, then the exit
    broker.programsSay(session, [record({ id: 'build', state: 'done', changed: 3 })]);
    broker.endShell(session, 1);
    await running.app!.nextEmit('code', 'terminal.CRASHED');
    expect((await listed(terminalId))?.statuses, 'still there to be looked at').toEqual([
      expect.objectContaining({ id: 'build', state: 'done' }),
    ]);

    await answered(running.app!.ask('terminal', 'RESTART', { terminalId }, { client: WINDOW }));
    await running.app!.nextEmit('code', 'terminal.RESTARTED');
    expect(await listed(terminalId), 'the new shell has said nothing').not.toHaveProperty('statuses');
  });
});

describe('a terminal whose session outlived this process', () => {
  it('starts from what its programs were saying and what the person had seen of it', async () => {
    const broker = recordingBroker({ pidBase: 7300 });
    const { services } = await import('@apackdev/sdk/services');
    const survivor = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
    broker.programsSay(survivor.id, [record({ state: 'done', changed: 6 }), record({ id: 'later', state: 'error', changed: 9 })]);
    const id = newId('Terminal');
    terminalCommands.create({
      id,
      title: 'survivor',
      shell: defaultShell(),
      cwd: '/tmp',
      session: survivor.id,
    });
    terminalCommands.recordStatusSeen(id, survivor.id, 6);

    const app = (running.app = await startApp({ systems: ['terminal'] }));
    await app.connect();

    expect((await listed(id))?.statuses).toEqual([
      expect.objectContaining({ id: '', state: 'done', seen: true }),
      expect.objectContaining({ id: 'later', state: 'error', seen: false }),
    ]);
  });

  it('is listed as what needs the person once every terminal is back, and not as nothing before', async () => {
    let held: Promise<void> | undefined;
    let goOn = () => {};
    const broker = recordingBroker({ pidBase: 7500, beforeOpen: () => held });
    const { services } = await import('@apackdev/sdk/services');
    const survivor = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
    broker.programsSay(survivor.id, [record({ state: 'blocked', kind: 'permission' })]);
    for (const session of [survivor.id, 'one-that-ended'])
      terminalCommands.create({ id: newId('Terminal'), title: session, shell: defaultShell(), cwd: '/tmp', session });
    held = new Promise((resolve) => (goOn = resolve));

    const app = (running.app = await startApp({ systems: ['terminal'] }));
    const list = app.watchView<AttentionItem[]>('terminal', 'attention');
    await settles(() => expect(broker.adopted).toEqual([survivor.id, 'one-that-ended']));
    await app.settle();
    expect(list.updates).toEqual([]);
    goOn();
    expect(await list.next()).toMatchObject({ ok: true, value: [{ reason: 'permission', title: expect.stringContaining('codex') }] });
  });

  it('reads a mark made for another session as nothing seen', async () => {
    const broker = recordingBroker({ pidBase: 7400 });
    const { services } = await import('@apackdev/sdk/services');
    const survivor = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
    broker.programsSay(survivor.id, [record({ state: 'done', changed: 2 })]);
    const id = newId('Terminal');
    terminalCommands.create({
      id,
      title: 'survivor',
      shell: defaultShell(),
      cwd: '/tmp',
      session: survivor.id,
    });
    // A count starts again with each session, so one from the shell before says nothing of this one
    terminalCommands.recordStatusSeen(id, 'the-session-before', 50);

    const app = (running.app = await startApp({ systems: ['terminal'] }));
    await app.connect();
    expect((await listed(id))?.statuses?.[0]?.seen).toBe(false);
  });
});
