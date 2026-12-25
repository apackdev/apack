// What the terminals write of themselves, which has to survive the window that asked for it going away.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { resetTestData } from '@apackdev/tools/testing/harness';
import { terminalSystem } from '#features/terminal/be/system.ts';
import { terminalCommands, terminalQueries } from '#features/terminal/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import { startInstrumentedSystem } from '../../../_support/instrumented-system.ts';
import { recordingBroker } from './_support/recording-broker.ts';

afterEach(() => {
  vi.restoreAllMocks();
  resetTestData();
});

describe('the rows of terminals', () => {
  it('are written in a step, one restart at a time, and still are when the window that asked has gone', async () => {
    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    let enteredCreate!: () => void;
    const createEntered = new Promise<void>((resolve) => {
      enteredCreate = resolve;
    });
    let gateNextOpen = false;
    const broker = recordingBroker({
      pidBase: 5100,
      beforeOpen: async () => {
        if (!gateNextOpen) return;
        gateNextOpen = false;
        enteredCreate();
        await createGate;
      },
    });
    settingsOf('terminal').set({ path: ['restore'], value: false });

    const term = startInstrumentedSystem('default-setup/terminal', terminalSystem, {});
    try {
      const told = (type: string) => term.broadcasts.filter(({ event }) => event.type === type).map(({ event }) => event.data);
      const dbWritesInTx: Array<{ op: string; inTx: boolean }> = [];
      const origCreate = terminalCommands.create.bind(terminalCommands);
      const origRecordSession = terminalCommands.recordSession.bind(terminalCommands);
      const origUpdateCwd = terminalCommands.updateCwd.bind(terminalCommands);
      const origMarkClosed = terminalCommands.markClosed.bind(terminalCommands);

      vi.spyOn(terminalCommands, 'create').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'create', inTx: term.inTransaction() });
        return origCreate(...args);
      });
      vi.spyOn(terminalCommands, 'recordSession').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'recordSession', inTx: term.inTransaction() });
        return origRecordSession(...args);
      });
      vi.spyOn(terminalCommands, 'updateCwd').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'updateCwd', inTx: term.inTransaction() });
        return origUpdateCwd(...args);
      });
      vi.spyOn(terminalCommands, 'markClosed').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'markClosed', inTx: term.inTransaction() });
        return origMarkClosed(...args);
      });

      // What it restored is there before anything is asked of it
      expect((await term.ask('LIST', {})).ok).toBe(true);

      // 1. A terminal whose asker leaves while its shell starts is still kept, and every window still hears of it
      gateNextOpen = true;
      const { cancel } = term.askCancellable('CREATE', { title: 'one' });
      await createEntered;
      cancel();
      releaseCreate();
      await settles(() => expect(told('terminal.CREATED')).toHaveLength(1));
      const [row] = terminalQueries.all();
      const terminalId = row!.id;
      expect(row!.session).toBe(broker.opened[0]!.id);

      // 2. Two restarts at once are one
      term.broadcasts.length = 0;
      const [r1, r2] = await Promise.all([term.ask('RESTART', { terminalId }), term.ask('RESTART', { terminalId })]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(broker.opened).toHaveLength(2);
      expect(told('terminal.RESTARTED')).toHaveLength(1);

      // 3. Where its shell went
      const latestSession = broker.opened.at(-1)!;
      broker.happens(latestSession.id, { kind: 'cwdChanged', cwd: '/tmp' });
      await settles(() => expect(dbWritesInTx.some((w) => w.op === 'updateCwd')).toBe(true));

      // 4. Its shell ending by itself
      broker.endShell(latestSession.id, 0);
      await settles(() => expect(dbWritesInTx.some((w) => w.op === 'markClosed')).toBe(true));
      expect(terminalQueries.byId(terminalId as never)).toBeUndefined();

      expect(dbWritesInTx.length).toBeGreaterThanOrEqual(4);
      expect(dbWritesInTx.every((w) => w.inTx)).toBe(true);
      expect(term.defects).toEqual([]);

      // 5. A row that could not be written is the asker's failure, and no window hears of a terminal
      term.broadcasts.length = 0;
      vi.spyOn(terminalCommands, 'create').mockImplementationOnce(() => {
        throw new Error('simulated terminal DB failure');
      });
      const failedCreate = await term.ask('CREATE', { title: 'broken' });
      expect(failedCreate).toMatchObject({ ok: false, failure: { message: expect.stringContaining('simulated terminal DB failure') } });
      expect(told('terminal.CREATED')).toEqual([]);

      // 6. One is closed to the end by a window that has gone
      const last = (await term.ask('CREATE', {})) as { ok: true; value: { id: string } };
      term.askCancellable('CLOSE', { terminalId: last.value.id }).cancel();
      await settles(() => expect(told('terminal.CLOSED')).toEqual([{ terminalId: last.value.id }]));
      expect(terminalQueries.all()).toEqual([]);
      expect(broker.terminated).toContain(broker.opened.at(-1)!.id);
    } finally {
      term.stop();
    }
  });

  it('say why there is no terminal: a target nobody set up, a row not written, one too many', async () => {
    const broker = recordingBroker({ pidBase: 5400 });
    settingsOf('terminal').set({ path: ['restore'], value: false });
    settingsOf('terminal').set({ path: ['max'], value: 1 });
    const term = startInstrumentedSystem('default-setup/terminal', terminalSystem, {});
    try {
      const badTarget = await term.ask('CREATE', { target: 'missing-target' });
      expect(badTarget).toMatchObject({ ok: false, failure: { kind: 'invalid' } });

      const createSpy = vi.spyOn(terminalCommands, 'create').mockImplementationOnce(() => {
        throw new Error('terminal DB write failed');
      });
      const failedCreate = await term.ask('CREATE', { cwd: '/tmp' });
      expect(failedCreate).toMatchObject({ ok: false, failure: { kind: 'failed', message: 'terminal DB write failed' } });
      expect(term.broadcasts.some((b) => b.event.type === 'terminal.CREATED')).toBe(false);
      expect(term.defects).toEqual([]);
      createSpy.mockRestore();

      expect(broker.opened, 'a shell was started that no terminal has').toEqual([]);

      const [first, overLimit] = await Promise.all([term.ask('CREATE', { cwd: '/tmp' }), term.ask('CREATE', { cwd: '/tmp' })]);
      expect(first.ok).toBe(true);
      const terminalId = (first as { ok: true; value: { id: string } }).value.id;
      expect(overLimit, 'one that is still being opened counts too').toMatchObject({ ok: false, failure: { kind: 'limit-reached' } });

      const keepDenied = await term.ask('KEEP', { terminalId, kept: true });
      expect(keepDenied).toMatchObject({ ok: false, failure: { kind: 'invalid' } });

      expect(term.defects).toEqual([]);
      expect(broker.opened).toHaveLength(1);
    } finally {
      term.stop();
    }
  });
});
