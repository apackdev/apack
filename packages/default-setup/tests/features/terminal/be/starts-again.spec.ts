// A terminal is not its shell: what happens to one when the other ends.
//
// **The status is the whole of the decision, because only the status says whether the user meant it.**
// `exit`, `logout` and Ctrl-D all end a shell with 0 and all mean "close this". A segfault, an OOM kill and
// a `set -e` script failing do not — and the terminal is where the reason is written, so taking the window
// away takes the error with it. That is why a crash keeps the terminal, for another shell to be started under it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData, startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { reported } from './_support/reported.ts';
import { answered } from '../../../_support/asks.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

async function aTerminal() {
  const broker = recordingBroker({ pidBase: 5000 });
  const app = await startApp({ systems: ['terminal'] });
  await app.connect();
  const info = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));
  const list = () => answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
  const emittedOf = (type: string) => app.emitted('code').filter((e) => e.type === type);
  return { broker, app, info, list, emittedOf };
}

describe('a shell ending under its terminal', () => {
  it('takes the terminal with it when the user ended it', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();

    broker.endShell('broker-1', 0);
    await app.nextEmit('code', 'terminal.CLOSED');

    expect(await list(), 'a clean exit closes the terminal').toEqual([]);
    expect(emittedOf('terminal.CLOSED')).toEqual([expect.objectContaining({ data: { terminalId: info.id } })]);
    expect(emittedOf('terminal.CRASHED'), 'and is not a crash').toEqual([]);
    await app.stop();
    resetTestData();
  });

  it('leaves the terminal, marked, when the shell died badly', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();

    broker.endShell('broker-1', 139);
    await app.nextEmit('code', 'terminal.CRASHED');

    const [kept] = await list();
    expect(kept?.id, 'the terminal is still there to be read').toBe(info.id);
    expect(kept?.active).toBe(false);
    expect(kept?.exited).toEqual({ code: 139 });
    expect(emittedOf('terminal.CRASHED')).toEqual([expect.objectContaining({ data: { terminalId: info.id, code: 139 } })]);
    expect(emittedOf('terminal.CLOSED'), 'which is not the terminal closing').toEqual([]);
    await app.stop();
    resetTestData();
  });

  /** A signal leaves no status at all, and that is not the same as succeeding */
  it('treats a shell killed by a signal as a crash', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();

    broker.endShell('broker-1', null);
    await app.nextEmit('code', 'terminal.CRASHED');

    expect(await list()).toHaveLength(1);
    expect(emittedOf('terminal.CRASHED')).toEqual([expect.objectContaining({ data: { terminalId: info.id, code: null } })]);
    await app.stop();
    resetTestData();
  });
});

describe('restarting a terminal', () => {
  /**
   * The id is what every tab, pin, group and position is keyed by, so a restart that mints a new one loses all
   * of them — and loses the transcript of the shell that just failed, which is usually what the user restarted
   * it to read.
   */
  it('keeps the terminal and starts another shell under it', async () => {
    const { broker, app, info, list } = await aTerminal();

    broker.endShell('broker-1', 139);
    await app.nextEmit('code', 'terminal.CRASHED');
    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    const restarted = (await app.nextEmit('code', 'terminal.RESTARTED')).data as TerminalInfo;

    expect(restarted.id, 'the same terminal').toBe(info.id);
    expect(restarted.session, 'which is how a window tells one shell from the next').toBe(broker.opened[1]!.id);
    expect(restarted.active).toBe(true);
    expect(restarted.exited, 'no longer dead').toBeUndefined();
    expect(restarted.pid, 'a different process').not.toBe(info.pid);
    expect(await list(), 'and still one terminal, not two').toHaveLength(1);
    await app.stop();
    resetTestData();
  });

  /**
   * **A restart ends the old shell, and that ending must reach nobody.**
   */
  it('restarts a shell that is still running, and the old one ending reaches nobody', async () => {
    const { broker, app, info, emittedOf } = await aTerminal();

    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    const restarted = (await app.nextEmit('code', 'terminal.RESTARTED')).data as TerminalInfo;
    await settles(() => expect(broker.terminated).toEqual([info.session]));
    await app.settle();

    expect(restarted.session).toBe(broker.opened[1]!.id);
    expect(restarted.pid).not.toBe(info.pid);
    expect(emittedOf('terminal.CLOSED'), 'the replaced session read as the terminal closing').toEqual([]);
    expect(emittedOf('terminal.CRASHED'), 'the replaced session read as a crash, so a live terminal was marked dead').toEqual([]);
    expect(restarted.exited, 'the restarted terminal carries an exit status').toBeUndefined();
    expect(restarted.active, 'the restarted terminal is not active').toBe(true);
    await app.stop();
    resetTestData();
  });

  it.each([
    [0, 'terminal.CLOSED'],
    [139, 'terminal.CRASHED'],
  ])('is done once a shell was started, though that one ends at once with %i', async (code, news) => {
    const { broker, app, info, emittedOf } = await aTerminal();
    broker.endAtOnce(2, code);

    expect(await app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW })).toMatchObject({ ok: true });
    await app.nextEmit('code', news);
    expect(emittedOf('terminal.RESTARTED')).toHaveLength(1);
    expect(emittedOf(news)).toHaveLength(1);
    await app.stop();
    resetTestData();
  });

  it('takes up the shell again whose connection was lost, which may be running still', async () => {
    const { broker, app, info, list } = await aTerminal();
    broker.losesConnection(info.session!);
    await app.nextEmit('code', 'terminal.CRASHED');
    expect((await list())[0]).toMatchObject({ active: false, exited: { code: null } });

    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    expect((await list())[0]).toMatchObject({ active: true, session: info.session });
    expect(broker.opened, 'another shell was started beside it').toHaveLength(1);
    await app.stop();
    resetTestData();
  });

  it('has no shell when the row could not be written that names it, and can be started again', async () => {
    const { broker, app, info, list } = await aTerminal();
    vi.spyOn(terminalCommands, 'recordSession').mockImplementationOnce(() => {
      throw new Error('the disk is full');
    });
    const refused = await app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW });
    expect(refused).toMatchObject({ ok: false, failure: { message: 'the disk is full' } });
    expect(broker.opened).toHaveLength(2);
    await settles(() => expect(broker.terminated, 'a shell goes on that no row names').toEqual(broker.opened.map(({ id }) => id)));
    expect((await list())[0]).toMatchObject({ id: info.id, active: false });

    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    expect((await list())[0]).toMatchObject({ active: true });
    await app.stop();
    resetTestData();
    takeSystemErrors();
  });

  it('looks for no shell that was seen to end', async () => {
    const { broker, app, info } = await aTerminal();
    broker.endShell(info.session!, null, 'SIGKILL');
    await app.nextEmit('code', 'terminal.CRASHED');

    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    expect(broker.adopted).toEqual([]);
    expect(broker.opened).toHaveLength(2);
    await app.stop();
    resetTestData();
  });

  it('starts it at home when the folder it was in is gone', async () => {
    const { broker, app, info, list } = await aTerminal();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'a-worktree-'));
    broker.happens(info.session!, { kind: 'cwdChanged', cwd: folder });
    await app.nextEmit('code', 'terminal.CWD_CHANGED');
    fs.rmSync(folder, { recursive: true });

    await answered(app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW }));
    expect(broker.opened[1]!.options.cwd, 'no shell starts in a folder that is not there').toBe(os.homedir());
    expect((await list())[0]!.cwd).toBe(os.homedir());
    await app.stop();
    resetTestData();
  });

  it('refuses for a terminal that is not there', async () => {
    const { app } = await aTerminal();

    expect(await app.ask('terminal', 'RESTART', { terminalId: 'Terminal-not-a-real-one' }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'not-found' },
    });
    await app.stop();
    resetTestData();
  });
});

describe('closing a terminal whose shell has already gone', () => {
  it('completes the close itself, there being no exit left to wait for', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();
    broker.endShell('broker-1', 139);
    await app.nextEmit('code', 'terminal.CRASHED');
    expect(await list(), 'kept, so the user can read what it said').toHaveLength(1);

    await answered(app.ask('terminal', 'CLOSE', { terminalId: info.id }, { client: WINDOW }));
    await app.nextEmit('code', 'terminal.CLOSED');

    expect(await list(), 'so the close finishes here').toEqual([]);
    expect(emittedOf('terminal.CLOSED'), 'every window is told, or they go on drawing it').toEqual([
      expect.objectContaining({ data: { terminalId: info.id } }),
    ]);
    expect(
      terminalQueries.all().map((row) => row.id),
      'and the row goes too, or the next boot restores a terminal that was closed',
    ).not.toContain(info.id);
    await app.stop();
    resetTestData();
  });

  it('reports a failure when writing to it, rather than reporting one that landed nowhere', async () => {
    const { broker, app, info, emittedOf } = await aTerminal();
    broker.endShell('broker-1', 139);
    await app.nextEmit('code', 'terminal.CRASHED');
    await answered(app.ask('terminal', 'RENAME', { terminalId: info.id, customTitle: 'Deploys' }, { client: WINDOW }));

    await app.send('terminal', { type: 'INPUT', terminalId: info.id, data: 'ls\n' }, { client: WINDOW });

    expect(await reported(), 'there is no pty on the other end').toMatchObject({
      source: 'terminal',
      operation: 'input',
      message: `"Deploys" isn't running`,
    });
    expect(emittedOf('terminal.CLOSED')).toEqual([]);
    await app.stop();
    resetTestData();
  });
});

describe('a close the broker refuses', () => {
  it('still tells every window, having forgotten the terminal here', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();
    broker.refuseTerminate('broker-1');

    expect(await app.ask('terminal', 'CLOSE', { terminalId: info.id }, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'broker-refused' },
    });
    await app.nextEmit('code', 'terminal.CLOSED');

    expect(await list(), 'the terminal is gone from here').toEqual([]);
    expect(emittedOf('terminal.CLOSED'), 'so the windows have to hear it as well').toEqual([
      expect.objectContaining({ data: { terminalId: info.id } }),
    ]);
    await app.stop();
    resetTestData();
  });
});

describe('a terminal whose first shell cannot be started', () => {
  it('is none: whoever asked is told why, and nothing is left of it', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();
    broker.refuseOpen(2, 'forkpty: Resource temporarily unavailable');

    expect(await app.ask('terminal', 'CREATE', {}, { client: WINDOW })).toMatchObject({
      ok: false,
      failure: { kind: 'failed', message: 'forkpty: Resource temporarily unavailable' },
    });

    expect((await list()).map(({ id }) => id)).toEqual([info.id]);
    expect(terminalQueries.all().map(({ id }) => id)).toEqual([info.id]);
    expect(emittedOf('terminal.CREATED'), 'no window is told of one').toHaveLength(1);
    expect(emittedOf('terminal.CRASHED'), 'and of none that ended').toEqual([]);
    await app.stop();
    resetTestData();
  });
});

describe('a restart that cannot start a shell', () => {
  it('reports the terminal dead instead of leaving it looking live', async () => {
    const { broker, app, info, list, emittedOf } = await aTerminal();
    broker.refuseOpen(2);

    expect(await app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW })).toMatchObject({
      ok: false,
    });
    await app.nextEmit('code', 'terminal.CRASHED');

    const [kept] = await list();
    expect(kept?.active).toBe(false);
    expect(kept?.exited).toEqual({ code: null });
    expect(emittedOf('terminal.CRASHED'), 'a rejection reaches the asker alone, so the rest are told this way').toEqual([
      expect.objectContaining({ data: { terminalId: info.id, code: null } }),
    ]);
    await app.stop();
    resetTestData();
  });

  it('leaves a terminal that can still be closed', async () => {
    const { broker, app, info, list } = await aTerminal();
    broker.refuseOpen(2);
    expect(await app.ask('terminal', 'RESTART', { terminalId: info.id }, { client: WINDOW })).toMatchObject({
      ok: false,
    });

    await answered(app.ask('terminal', 'CLOSE', { terminalId: info.id }, { client: WINDOW }));
    expect(await list()).toEqual([]);
    await app.stop();
    resetTestData();
  });
});
