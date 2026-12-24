// What a terminal's tab shows that its screen does not — a bell, a notification, progress, that it keeps
// running — and the recording a window opens to look back through one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { TerminalSignals } from '#features/code/fe/features/terminal/signals.ts';
import { terminalState } from '#features/code/fe/features/terminal/state.ts';
import { startMachine } from '../../_support/asks.ts';

const aTerminal = (id: string) => ({ id, title: id, cwd: '/tmp', active: true }) as never;

const running: Array<{ stop(): void }> = [];

async function started() {
  const h = startMachine(terminalState);
  running.push(h);
  h.send({ type: 'terminal.REFRESH_LIST' });
  await h.latestAsk('LIST').answer([aTerminal('t-1'), aTerminal('t-2')]);
  h.reset();
  return {
    h,
    data: () => h.read().data,
    asked: () => h.made.map(({ event }) => event),
    sent: () => h.tells.map(({ event }) => event),
  };
}

beforeEach(() => void startFeTestRuntime({ settings: fakeSettings() }));
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what a terminal's program says off its screen", () => {
  /** Two terminals, and what is known of what the program in each said */
  async function said() {
    const { h } = await started();
    const signalsOf = (id: string) => (h.child('signals', id) as { data: TerminalSignals } | undefined)?.data;
    const progress = (id: string, state: 'running' | 'none', percent: number | null = null) =>
      h.send({ type: 'terminal.PROGRESS', data: { terminalId: id, state, percent } });
    /** Has it ring and say something in words */
    const calls = (id: string) => {
      h.send({ type: 'terminal.BELL', data: { terminalId: id, bellId: `${id}#1` } });
      h.send({ type: 'terminal.NOTIFIED', data: { terminalId: id, notificationId: `${id}#2`, title: 'Build', body: 'finished' } });
    };
    return { h, signalsOf, progress, calls };
  }
  const CALLED = { hasRung: true, message: { title: 'Build', body: 'finished' } };
  const QUIET = { hasRung: false, message: null };

  it('is kept until the person looks at it, and of each by itself', async () => {
    const { h, signalsOf, calls } = await said();
    expect(signalsOf('t-1')).toMatchObject({ ...QUIET, progress: null });
    calls('t-1');
    calls('t-2');
    expect([signalsOf('t-1'), signalsOf('t-2')]).toMatchObject([CALLED, CALLED]);

    h.send({ type: 'terminal.SEEN', terminalId: 't-1' });
    expect([signalsOf('t-1'), signalsOf('t-2')]).toMatchObject([QUIET, CALLED]);
  });

  it('shows how far along it says it is, until it says it is done, and that outlasts being looked at', async () => {
    const { h, signalsOf, progress } = await said();
    progress('t-1', 'running', 40);
    h.send({ type: 'terminal.SEEN', terminalId: 't-1' });
    expect(signalsOf('t-1')?.progress).toEqual({ state: 'running', percent: 40 });
    progress('t-1', 'none');
    expect(signalsOf('t-1')?.progress).toBeNull();
  });

  it('is forgotten with the terminal, also where the list alone says that it is gone', async () => {
    const { h, signalsOf, calls } = await said();
    calls('t-1');
    calls('t-2');
    h.send({ type: 'terminal.CLOSED', data: { terminalId: 't-1' } });
    expect([signalsOf('t-1'), signalsOf('t-2')]).toMatchObject([undefined, CALLED]);

    h.send({ type: 'terminal.REFRESH_LIST' });
    await h.latestAsk('LIST').answer([aTerminal('t-1')]);
    expect([signalsOf('t-1'), signalsOf('t-2')]).toMatchObject([QUIET, undefined]);
    // What still arrives of one that is gone is of nobody
    calls('t-2');
    expect(signalsOf('t-2')).toBeUndefined();
  });

  // A program that died has nobody left to say that it is no longer at 40 percent
  it('goes as another shell runs in the terminal', async () => {
    const { h, signalsOf, progress, calls } = await said();
    for (const id of ['t-1', 't-2']) {
      progress(id, 'running', 40);
      calls(id);
    }
    h.send({ type: 'terminal.RESTARTED', data: aTerminal('t-1') });
    expect(signalsOf('t-1')).toMatchObject({ ...QUIET, progress: null });
    expect(signalsOf('t-2')).toMatchObject({ ...CALLED, progress: { percent: 40 } });
  });
});

describe('a terminal that keeps running', () => {
  it('is asked for of the backend, and marked when the backend says it is', async () => {
    const { h, data, asked } = await started();
    h.send({ type: 'terminal.KEEP', terminalId: 't-1', kept: true });
    expect(asked()).toEqual([{ type: 'KEEP', terminalId: 't-1', kept: true }]);
    expect(data().terminals['t-1']?.kept, 'marked before the backend agreed').toBeUndefined();

    h.send({ type: 'terminal.KEPT', data: { terminalId: 't-1', kept: true } });
    expect(Object.values(data().terminals).map(({ id, kept }) => [id, kept])).toEqual([
      ['t-1', true],
      ['t-2', undefined],
    ]);
  });
});

describe('looking back through a terminal', () => {
  it('opens at the end, and shows one moment after another: of those passed over, the last', async () => {
    const { h, data, asked } = await started();
    h.send({ type: 'terminal.REWIND', terminalId: 't-1' });
    expect(asked()).toEqual([{ type: 'REWIND', terminalId: 't-1' }]);
    expect(data().rewind).toBeNull();
    await h.latestAsk('REWIND').answer({ terminalId: 't-1', session: 'r-4', first: 100, last: 900 });
    expect(data().rewind).toEqual({ terminalId: 't-1', session: 'r-4', first: 100, last: 900, at: 900 });

    h.reset();
    for (const at of [700, 600, 451]) h.send({ type: 'terminal.REWIND_SEEK', at });
    expect(asked()).toEqual([{ type: 'REWIND_SEEK', session: 'r-4', at: 700 }]);
    expect(data().rewind?.at, 'the slider went back under the pointer').toBe(451);
    await h.latestAsk('REWIND_SEEK').answer({ session: 'r-4', at: 700 });
    expect(asked().slice(1)).toEqual([{ type: 'REWIND_SEEK', session: 'r-4', at: 451 }]);
    expect(data().rewind?.at).toBe(451);
    // Its beginning may no longer be kept by then, and the oldest moment that is comes in its place
    await h.latestAsk('REWIND_SEEK').answer({ session: 'r-4', at: 500 });
    expect(asked()).toHaveLength(2);
    expect(data().rewind?.at).toBe(500);
  });

  it('is closed by whoever shows it, and not by one whose recording is no longer open', async () => {
    const { h, data, asked, sent } = await started();
    h.send({ type: 'terminal.REWIND', terminalId: 't-1' });
    await h.latestAsk('REWIND').answer({ terminalId: 't-1', session: 'r-4', first: 100, last: 900 });
    h.send({ type: 'terminal.REWIND_SEEK', at: 450 });
    const late = h.latestAsk('REWIND_SEEK');
    h.send({ type: 'terminal.REWIND', terminalId: 't-2' });
    await h.latestAsk('REWIND').answer({ terminalId: 't-2', session: 'r-5', first: 200, last: 800 });

    h.reset();
    h.send({ type: 'terminal.REWIND_CLOSE', session: 'r-4' });
    expect(sent(), 'the backend closed the one before').toEqual([]);
    h.send({ type: 'terminal.REWIND_SEEK', at: 300 });
    expect(asked(), 'it waits for a moment of the one before').toEqual([{ type: 'REWIND_SEEK', session: 'r-5', at: 300 }]);
    await late.answer({ session: 'r-4', at: 450 });
    expect(data().rewind).toMatchObject({ session: 'r-5', at: 300 });

    h.send({ type: 'terminal.REWIND_CLOSE', session: 'r-5' });
    h.send({ type: 'terminal.REWIND_CLOSE', session: 'r-5' });
    expect(sent()).toEqual([{ type: 'REWIND_CLOSE', session: 'r-5' }]);
    expect(data().rewind).toBeNull();
  });
});

describe("what a program's clipboard write does in a window", () => {
  /**
   * Has a program copy this, and answers what reached the main process. The function is a plain one: a mock would take
   * up a refusal by itself, and none that nobody takes up would fail the run
   */
  async function copied(text: string, answer: () => Promise<boolean>) {
    const taken: string[] = [];
    vi.stubGlobal('electronAPI', {
      clipboard: {
        writeText: (written: string) => {
          taken.push(written);
          return answer();
        },
      },
    });
    const { h } = await started();
    h.send({ type: 'terminal.CLIPBOARD', data: { terminalId: 't-1', text } });
    // A promise nobody handles is reported after the turn in which it failed
    await new Promise((resolve) => setImmediate(resolve));
    return taken;
  }

  it('is handed to the main process, whether or not this window has the focus', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(await copied('copied by a program', async () => true)).toEqual(['copied by a program']);
  });

  it('that the main process fails to take leaves the window as it was: no error reaches it', async () => {
    expect(await copied('x', () => Promise.reject(new Error('ipc failed')))).toEqual(['x']);
  });
});
