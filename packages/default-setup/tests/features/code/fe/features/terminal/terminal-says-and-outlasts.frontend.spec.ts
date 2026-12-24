// What a terminal's tab shows that its screen does not — a bell, a notification, progress, that it keeps
// running — and the recording a window opens to look back through one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { terminalState } from '#features/code/fe/features/terminal/state.ts';
import { startMachine } from '../../_support/asks.ts';

const aTerminal = (id: string) => ({ id, title: id, cwd: '/tmp', active: true }) as never;

const running: Array<{ stop(): void }> = [];

async function started() {
  const h = startMachine(terminalState, { reports: ['TERMINALS_CHANGED'] });
  running.push(h);
  h.send({ type: 'terminal.REFRESH_LIST' });
  await h.latestAsk('LIST').answer([aTerminal('t-1'), aTerminal('t-2')]);
  h.reset();
  return {
    h,
    activity: () => h.read().data.activity,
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
  it('marks its tab until the person looks at it, and only its own', async () => {
    const { h, activity } = await started();
    h.send({ type: 'terminal.BELL', data: { terminalId: 't-1', bellId: 't-1#1' } });
    h.send({ type: 'terminal.NOTIFIED', data: { terminalId: 't-1', notificationId: 't-1#2', title: 'Build', body: 'finished' } });
    h.send({ type: 'terminal.BELL', data: { terminalId: 't-2', bellId: 't-2#1' } });
    expect(activity()).toEqual({ 't-1': { bell: true, notification: { title: 'Build', body: 'finished' } }, 't-2': { bell: true } });

    h.send({ type: 'terminal.SEEN', terminalId: 't-1' });
    expect(activity()).toEqual({ 't-1': {}, 't-2': { bell: true } });
  });

  it('shows how far along it says it is, until it says it is done, and that outlasts being looked at', async () => {
    const { h, activity } = await started();
    h.send({ type: 'terminal.PROGRESS', data: { terminalId: 't-1', state: 'running', percent: 40 } });
    h.send({ type: 'terminal.SEEN', terminalId: 't-1' });
    expect(activity()['t-1']).toEqual({ progress: { state: 'running', percent: 40 } });
    h.send({ type: 'terminal.PROGRESS', data: { terminalId: 't-1', state: 'none', percent: null } });
    expect(activity()['t-1']).toEqual({});
  });

  it('keeps the name it gave its terminal, until it takes the name back', async () => {
    const { h, activity } = await started();
    h.send({ type: 'terminal.TITLED', data: { terminalId: 't-1', title: 'vim notes.md' } });
    expect(activity()['t-1']).toEqual({ title: 'vim notes.md' });
    h.send({ type: 'terminal.TITLED', data: { terminalId: 't-1', title: '' } });
    expect(activity()['t-1']).toEqual({});
  });

  it('is forgotten with the terminal', async () => {
    const { h, activity } = await started();
    h.send({ type: 'terminal.BELL', data: { terminalId: 't-1', bellId: 't-1#1' } });
    h.send({ type: 'terminal.CLOSED', data: { terminalId: 't-1' } });
    expect(activity()).toEqual({});
  });

  // A program that died has nobody left to say that it is no longer at 40 percent
  it('goes as the terminal is restarted, but for a name, which the new shell may have told by then', async () => {
    const { h, activity } = await started();
    for (const terminalId of ['t-1', 't-2']) {
      h.send({ type: 'terminal.PROGRESS', data: { terminalId, state: 'running', percent: 40 } });
      h.send({ type: 'terminal.BELL', data: { terminalId, bellId: `${terminalId}#1` } });
      h.send({ type: 'terminal.NOTIFIED', data: { terminalId, notificationId: `${terminalId}#2`, title: 'Build', body: 'half way' } });
    }
    h.send({ type: 'terminal.TITLED', data: { terminalId: 't-1', title: 'me@devbox' } });
    const other = activity()['t-2'];
    h.send({ type: 'terminal.RESTARTED', data: aTerminal('t-1') });
    expect(activity()).toEqual({ 't-1': { title: 'me@devbox' }, 't-2': other });
  });
});

describe('a terminal that keeps running', () => {
  it('is asked for of the backend, and marked when the backend says it is', async () => {
    const { h, data, asked } = await started();
    h.send({ type: 'terminal.KEEP', terminalId: 't-1', kept: true });
    expect(asked()).toEqual([{ type: 'KEEP', terminalId: 't-1', kept: true }]);
    expect(data().terminals.find(({ id }) => id === 't-1')?.kept, 'marked before the backend agreed').toBeUndefined();

    h.send({ type: 'terminal.KEPT', data: { terminalId: 't-1', kept: true } });
    expect(data().terminals.map(({ id, kept }) => [id, kept])).toEqual([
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
