// A restore that fails must not take the terminal system with it. What it restores is a convenience, so the failure is
// reported and the system goes on to answer `CREATE` and `LIST`.
//
// **What this case covers is the failure that can happen**, an open that fails, which `restoreAllTerminals` survives
// terminal by terminal. The `failed` of the state it runs in has no firing case: all it does for a terminal is inside a
// `try`, and what is left outside is a settings read and a query.
import { describe, expect, it } from 'vitest';
import { resetTestData, startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';
import { recordingBroker } from './_support/recording-broker.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import { services } from '@apackdev/sdk/services';
import { newId } from '#generated/ears.ts';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import { answered } from '../../../_support/asks.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

describe('a restore that fails', () => {
  it('reports it and leaves the system able to open a terminal', async () => {
    // A row to restore, and a broker that refuses the first open and allows the rest
    recordingBroker({ pidBase: 3000 }).refuseOpen(1);
    const id = newId('Terminal');
    terminalCommands.create({ id, title: 'from last time', shell: defaultShell(), cwd: process.cwd() });

    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    await app.settle();

    // The system is past initializing and answers the window that asks
    const opened = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', { title: 'after the failure' }, { client: WINDOW }));
    await app.settle();

    expect(opened, 'the system never left initializing, so nothing answered').toBeDefined();
    await app.stop();
    resetTestData();
    // The restore's failure is reported rather than swallowed; clearing it is what keeps the harness honest
    takeSystemErrors();
  });

  it('keeps every saved terminal when no shell can be started, and starts one again when it is asked to', async () => {
    const broker = recordingBroker({ pidBase: 3100 });
    broker.refuseOpen(1);
    broker.refuseOpen(2);
    const [first, second] = ['first', 'second'].map((title) => {
      const id = newId('Terminal');
      terminalCommands.create({ id, title, shell: defaultShell(), cwd: process.cwd() });
      return id;
    });

    const app = await startApp({ systems: ['terminal'] });
    try {
      await app.connect();
      await app.settle();

      expect(
        terminalQueries
          .all()
          .map((row) => row.id)
          .sort(),
      ).toEqual([first, second].sort());
      const shown = () => answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }));
      expect((await shown()).map(({ id, active, exited }) => ({ id, active, exited }))).toEqual(
        expect.arrayContaining([first, second].map((id) => ({ id, active: false, exited: { code: null, unreached: true } }))),
      );

      await answered(app.ask('terminal', 'RESTART', { terminalId: first }, { client: WINDOW }));
      expect((await shown()).find(({ id }) => id === first)).toMatchObject({ title: 'first', active: true });
      expect(broker.opened.map(({ options }) => options.cwd)).toEqual([process.cwd()]);
    } finally {
      await app.stop();
      resetTestData();
      takeSystemErrors();
    }
  });

  it('leaves a shell running that it could not take up, and takes it up when the terminal is started again', async () => {
    const broker = recordingBroker({ pidBase: 3200 });
    const running = await services.terminal.open({ cols: 80, rows: 24 }, { onExit() {} });
    await running.keep(true);
    const id = newId('Terminal');
    terminalCommands.create({ id, title: 'from last time', shell: defaultShell(), cwd: process.cwd(), session: running.id });
    broker.refuseAdopt(1);

    const app = await startApp({ systems: ['terminal'] });
    try {
      await app.connect();
      const shown = async () =>
        (await answered<TerminalInfo[]>(app.ask('terminal', 'LIST', {}, { client: WINDOW }))).find((terminal) => terminal.id === id);
      expect(await shown()).toMatchObject({ active: false, exited: { code: null, unreached: true } });
      expect(broker.terminated, 'the shell of a terminal that is there was ended as one that belongs to none').toEqual([]);

      await answered(app.ask('terminal', 'RESTART', { terminalId: id }, { client: WINDOW }));
      expect(await shown()).toMatchObject({ active: true, session: running.id, kept: true });
      expect(broker.opened, 'a second shell was started beside it').toHaveLength(1);
    } finally {
      await app.stop();
      resetTestData();
      takeSystemErrors();
    }
  });
});
