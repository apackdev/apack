// What a terminal's bell does on the window: it flashes the terminal for a moment, a run of bells is one flash, the
// setting says whether there is one, and a system notification is asked for only while the window is not focused, as
// it is for what a program says in words. The state decides all of it; the component only paints the flash it reports.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { BELL_FLASH_MS, BELL_WINDOW_MS, NOTIFY_WINDOW_MS } from '#features/code/fe/features/terminal/signals.ts';
import { terminalState } from '#features/code/fe/features/terminal/state.ts';
import type { TerminalSettings } from '#features/terminal/be/types.ts';
import { startMachine } from '../../_support/asks.ts';

const aTerminal = (id: string, customTitle?: string) => ({ id, title: 'zsh', customTitle, cwd: '/tmp', active: true }) as never;
let bellsSent = 0;
const bellOf = (terminalId: string, bellId: string) => ({ type: 'terminal.BELL', data: { terminalId, bellId } }) as never;

const running: Array<{ stop(): void }> = [];

/** A window in which a person chose this of a terminal's bell, and the flash and notification it showed */
async function window_(bell: TerminalSettings['bell'] = 'flash') {
  bellsSent = 0;
  stopFeTestRuntime();
  startFeTestRuntime({ settings: fakeSettings({ features: { 'default-setup/terminal': { bell } } }) });
  const h = startMachine(terminalState, { reports: ['TERMINALS_CHANGED'] });
  running.push(h);
  h.send({ type: 'terminal.REFRESH_LIST' });
  await h.latestAsk('LIST').answer([aTerminal('t-1', 'api'), aTerminal('t-2')]);

  // A flash begins where the terminal stops not flashing and starts: a change to some other field is not one
  const flashing = (terminalId = 't-1') =>
    (h.child('signals', terminalId) as { armed: { flash: boolean } } | undefined)?.armed.flash === true;
  const flashes: number[] = [];
  let now = 0;
  let wasFlashing = false;
  h.sys.subscribe(() => {
    const isFlashing = flashing();
    if (isFlashing && !wasFlashing) flashes.push(now);
    wasFlashing = isFlashing;
  });
  return {
    bell: (terminalId = 't-1') => h.send(bellOf(terminalId, `${terminalId}#${++bellsSent}`)),
    says: (title: string, body: string, terminalId = 't-1') =>
      h.send({ type: 'terminal.NOTIFIED', data: { terminalId, notificationId: `${terminalId}#${++bellsSent}`, title, body } }),
    flashing,
    flashStarts: () => flashes.slice(),
    advance: async (ms: number) => {
      now += ms;
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

let notify: ReturnType<typeof vi.fn>;
let hasFocus: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  notify = vi.fn().mockResolvedValue(true);
  vi.stubGlobal('electronAPI', { notify: { show: notify } });
  hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
  stopFeTestRuntime();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a bell on the window', () => {
  it('flashes the terminal for 150 ms, then the flash is over', async () => {
    const w = await window_();
    w.bell();
    expect(w.flashing(), 'a bell did not flash').toBe(true);
    await w.advance(BELL_FLASH_MS - 1);
    expect(w.flashing(), 'the flash ended early').toBe(true);
    await w.advance(1);
    expect(w.flashing(), 'the flash did not end after 150 ms').toBe(false);
  });

  it('flashes once for a run of bells inside 500 ms, and a bell during the flash does not restart it', async () => {
    const w = await window_();
    w.bell();
    await w.advance(100);
    w.bell();
    await w.advance(BELL_FLASH_MS - 100);
    expect(w.flashing(), 'the second bell restarted the flash').toBe(false);
    await w.advance(BELL_WINDOW_MS - BELL_FLASH_MS - 100);
    w.bell();
    expect(w.flashStarts(), 'bells inside 500 ms painted more than one flash').toEqual([0]);
  });

  it('flashes again for a bell after the 500 ms window has closed', async () => {
    const w = await window_();
    w.bell();
    await w.advance(BELL_WINDOW_MS);
    w.bell();
    expect(w.flashStarts()).toEqual([0, BELL_WINDOW_MS]);
  });

  it('only notifies where a person chose that', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('notify');
    w.bell();
    expect(w.flashing()).toBe(false);
    await w.advance(BELL_FLASH_MS);
    expect(w.flashStarts()).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('flashes a bell on a terminal of its own, not the others', async () => {
    const w = await window_();
    w.bell('t-2');
    expect(w.flashing('t-1')).toBe(false);
    expect(w.flashing('t-2')).toBe(true);
  });

  it('asks for a system notification when the window is not focused and the setting is on, by the name of the terminal', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell('t-1');
    w.bell('t-2');
    expect(notify.mock.calls).toEqual([
      ['api', 'Rang the bell', 't-1#1'],
      ['zsh', 'Rang the bell', 't-2#2'],
    ]);
  });

  it("passes the bell's own id as the notification tag, so each bell is its own notification", async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell('t-1');
    await w.advance(BELL_WINDOW_MS);
    w.bell('t-2');
    expect(notify.mock.calls.map((call) => call[2])).toEqual(['t-1#1', 't-2#2']);
  });

  it('does not ask for a system notification while the window is focused', async () => {
    hasFocus.mockReturnValue(true);
    (await window_('both')).bell();
    expect(notify).not.toHaveBeenCalled();
  });

  it('asks for no system notification where a person did not choose one', async () => {
    hasFocus.mockReturnValue(false);
    (await window_('flash')).bell();
    (await window_('mark')).bell();
    expect(notify).not.toHaveBeenCalled();
  });

  it('asks for one notification for a run of bells inside 1 s, and the flash is still one flash', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell();
    await w.advance(BELL_WINDOW_MS);
    w.bell();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(w.flashStarts()).toEqual([0, BELL_WINDOW_MS]);
  });

  it('does not notify a second bell 600 ms after the first, though the flash window has passed', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell();
    await w.advance(600);
    w.bell();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(w.flashStarts()).toEqual([0, 600]);
  });

  it('notifies a bell 1100 ms after the first, once the notification gate has closed', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell();
    await w.advance(1100);
    w.bell();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('a bell 200 ms after the first flashes nothing new and asks for no notification', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell();
    await w.advance(200);
    w.bell();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(w.flashStarts()).toEqual([0]);
  });

  it('gates notifications per terminal: a bell on another terminal inside the first gate is still notified', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell('t-1');
    await w.advance(NOTIFY_WINDOW_MS - 1);
    w.bell('t-2');
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls.map((call) => call[2])).toEqual(['t-1#1', 't-2#2']);
  });
});

describe('what a program says in words, on the window', () => {
  it('is a system notification of its own while the window is not focused, and none while it is', async () => {
    const w = await window_();
    w.says('Seen', 'already');
    expect(notify).not.toHaveBeenCalled();

    hasFocus.mockReturnValue(false);
    w.says('Build', 'finished');
    await w.advance(NOTIFY_WINDOW_MS);
    w.says('', 'and the tests');
    expect(notify.mock.calls).toEqual([
      ['Build', 'finished', 't-1#2'],
      ['api', 'and the tests', 't-1#3'],
    ]);
  });

  it('is cut to what a system notification may hold, which one longer is refused for', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_();
    w.says('t'.repeat(201), 'b'.repeat(1001));
    expect(notify).toHaveBeenCalledExactlyOnceWith(`${'t'.repeat(199)}…`, `${'b'.repeat(999)}…`, 't-1#1');
  });

  it('is shown right after a bell, holds a bell back, and once a second at most however often it is said', async () => {
    hasFocus.mockReturnValue(false);
    const w = await window_('both');
    w.bell();
    w.says('Build', 'finished');
    w.says('Build', 'finished again');
    await w.advance(BELL_WINDOW_MS);
    w.bell();
    expect(notify.mock.calls.map(([title, body]) => [title, body])).toEqual([
      ['api', 'Rang the bell'],
      ['Build', 'finished'],
    ]);

    await w.advance(NOTIFY_WINDOW_MS - BELL_WINDOW_MS);
    w.says('Build', 'finished once more');
    expect(notify).toHaveBeenCalledTimes(3);
  });
});
