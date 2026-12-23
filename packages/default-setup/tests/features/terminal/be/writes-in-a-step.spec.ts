// What the terminals write of themselves, which has to survive the window that asked for it going away.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTestData } from '@apackdev/testing/harness';
import { terminalSystem } from '#features/terminal/be/system.ts';
import { repository } from '#generated/repository.ts';
import { featureSettings } from '#generated/settings.ts';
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
    featureSettings.forFeature('code').set({ path: ['restoreTerminals'], value: false });

    const term = startInstrumentedSystem('default-setup/terminal', terminalSystem, {});
    try {
      const dbWritesInTx: Array<{ op: string; inTx: boolean }> = [];
      const origCreate = repository.terminalCommands.create.bind(repository.terminalCommands);
      const origRecordSession = repository.terminalCommands.recordSession.bind(repository.terminalCommands);
      const origUpdateCwd = repository.terminalCommands.updateCwd.bind(repository.terminalCommands);
      const origMarkClosed = repository.terminalCommands.markClosed.bind(repository.terminalCommands);

      vi.spyOn(repository.terminalCommands, 'create').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'create', inTx: term.inTransaction() });
        return origCreate(...args);
      });
      vi.spyOn(repository.terminalCommands, 'recordSession').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'recordSession', inTx: term.inTransaction() });
        return origRecordSession(...args);
      });
      vi.spyOn(repository.terminalCommands, 'updateCwd').mockImplementation((...args) => {
        dbWritesInTx.push({ op: 'updateCwd', inTx: term.inTransaction() });
        return origUpdateCwd(...args);
      });
      vi.spyOn(repository.terminalCommands, 'markClosed').mockImplementation((...args) => {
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
      await vi.waitFor(() => {
        expect(Object.keys((term.sys.read(term.handle)!.data as { terminals: Record<string, unknown> }).terminals)).toHaveLength(1);
      });
      const terminalId = Object.keys((term.sys.read(term.handle)!.data as { terminals: Record<string, unknown> }).terminals)[0]!;
      expect(repository.terminalQueries.byId(terminalId as never)).toBeDefined();
      expect(term.broadcasts.filter((b) => b.event.type === 'terminal.CREATED')).toHaveLength(1);

      // 2. Two restarts at once are one
      term.broadcasts.length = 0;
      const [r1, r2] = await Promise.all([term.ask('RESTART', { terminalId }), term.ask('RESTART', { terminalId })]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(dbWritesInTx.filter((w) => w.op === 'recordSession')).toHaveLength(1);
      expect(term.broadcasts.filter((b) => b.event.type === 'terminal.RESTARTED')).toHaveLength(1);

      // 3. Where its shell went
      const latestSession = broker.opened.at(-1)!;
      broker.happens(latestSession.id, { kind: 'cwdChanged', cwd: '/tmp' });
      await vi.waitFor(() => expect(dbWritesInTx.some((w) => w.op === 'updateCwd')).toBe(true));

      // 4. Its shell ending by itself
      broker.endShell(latestSession.id, 0);
      await vi.waitFor(() => expect(dbWritesInTx.some((w) => w.op === 'markClosed')).toBe(true));
      expect(repository.terminalQueries.byId(terminalId as never)).toBeUndefined();

      expect(dbWritesInTx.length).toBeGreaterThanOrEqual(4);
      expect(dbWritesInTx.every((w) => w.inTx)).toBe(true);
      expect(term.defects).toEqual([]);

      // 5. A row that could not be written is the asker's failure, and no window hears of a terminal
      term.broadcasts.length = 0;
      vi.spyOn(repository.terminalCommands, 'create').mockImplementationOnce(() => {
        throw new Error('simulated terminal DB failure');
      });
      const failedCreate = await term.ask('CREATE', { title: 'broken' });
      expect(failedCreate).toMatchObject({ ok: false, failure: { message: expect.stringContaining('simulated terminal DB failure') } });
      expect(term.broadcasts.filter((b) => b.event.type === 'terminal.CREATED')).toEqual([]);
    } finally {
      term.stop();
    }
  });

  it('say why there is no terminal: a target nobody set up, a row not written, one too many', async () => {
    const broker = recordingBroker({ pidBase: 5400 });
    featureSettings.forFeature('code').set({ path: ['restoreTerminals'], value: false });
    featureSettings.forFeature('code').set({ path: ['maxTerminals'], value: 1 });
    const term = startInstrumentedSystem('default-setup/terminal', terminalSystem, {});
    try {
      const badTarget = await term.ask('CREATE', { target: 'missing-target' });
      expect(badTarget).toMatchObject({ ok: false, failure: { kind: 'invalid' } });

      const createSpy = vi.spyOn(repository.terminalCommands, 'create').mockImplementationOnce(() => {
        throw new Error('terminal DB write failed');
      });
      const failedCreate = await term.ask('CREATE', { cwd: '/tmp' });
      expect(failedCreate).toMatchObject({ ok: false, failure: { kind: 'failed', message: 'terminal DB write failed' } });
      expect(term.broadcasts.some((b) => b.event.type === 'terminal.CREATED')).toBe(false);
      expect(term.defects).toEqual([]);
      createSpy.mockRestore();

      const first = await term.ask('CREATE', { cwd: '/tmp' });
      expect(first.ok).toBe(true);
      const terminalId = (first as { ok: true; value: { id: string } }).value.id;

      const overLimit = await term.ask('CREATE', { cwd: '/tmp' });
      expect(overLimit).toMatchObject({ ok: false, failure: { kind: 'limit-reached' } });

      const keepDenied = await term.ask('KEEP', { terminalId, kept: true });
      expect(keepDenied).toMatchObject({ ok: false, failure: { kind: 'invalid' } });

      expect(term.defects).toEqual([]);
      expect(broker.opened.length).toBeGreaterThanOrEqual(2);
    } finally {
      term.stop();
    }
  });
});
