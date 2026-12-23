// Terminal restore-gate abort safety: if terminalSystem stops (or an ask is cancelled)
// while terminal restoration is still pending, CREATE and other gated asks abort immediately
// after await without spawning an orphaned PTY.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import { mockService, resetTestData } from '@apackdev/testing/harness';
import { newId } from '#generated/ears.ts';
import { terminalCommands } from '../../../../src/features/terminal/be/repository/index.ts';
import { defaultShell } from '#features/terminal/be/known-shells.ts';
import { terminalSystem } from '#features/terminal/be/system.ts';

afterEach(() => {
  vi.restoreAllMocks();
  resetTestData();
});

describe('terminalSystem restore gate abort safety', () => {
  it('aborts CREATE without spawning a PTY when stopped during restore', async () => {
    let releaseRestore!: () => void;
    const restoreGate = new Promise<void>((resolve) => {
      releaseRestore = resolve;
    });
    let markRestoreStarted!: () => void;
    const restoreStarted = new Promise<void>((resolve) => {
      markRestoreStarted = resolve;
    });

    // Persist a terminal row with a session id so restoreAll blocks on `services.terminal.sessions()`
    const rowId = newId('Terminal');
    terminalCommands.create({
      id: rowId,
      title: 'Restoring',
      shell: defaultShell(),
      cwd: '/tmp',
      cols: 80,
      rows: 24,
      session: 'session-before',
    });

    const openSpy = vi.fn();
    mockService('terminal', {
      sessions: async () => {
        markRestoreStarted();
        await restoreGate;
        return [];
      },
      adopt: async () => {
        throw new Error('gone');
      },
      open: openSpy,
    } as never);

    const sys = system({ side: 'backend' });
    sys.attach({
      tell: () => {},
      ask: () => () => {},
      follow: (_feature, _view, _args, _updated, failed) => {
        failed({ kind: 'unavailable', message: 'not used' });
        return { stop: () => {} };
      },
    });

    try {
      const handle = sys.start('default-setup/terminal', terminalSystem);
      await restoreStarted;

      // Start CREATE while restoreAll is still pending
      const createOutcomePromise = sys.ask(handle, 'CREATE', { title: 'Test' });
      await Promise.resolve();

      // Stop the terminal system while restore is still pending: setup teardown resolves the restore gate,
      // and the ask's AbortSignal is aborted — CREATE must NOT spawn a PTY.
      sys.stop();
      releaseRestore();

      const outcome = await createOutcomePromise;
      expect(outcome.ok).toBe(false);
      expect(openSpy).not.toHaveBeenCalled();
    } finally {
      releaseRestore();
      sys.stop();
    }
  });
});
