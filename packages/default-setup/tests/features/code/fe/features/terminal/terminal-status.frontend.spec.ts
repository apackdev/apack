// What a terminal's programs say they are doing (OSC 7501), on the window: which one record the terminal is marked with, in
// what words, and when looking at the terminal says so to every window. The states are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { provide } from '#generated/fe.ts';
import type { TerminalActivity } from '#features/code/fe/features/terminal/state.ts';
import { statusSays, statusTitle, statusToShow, waited } from '#features/code/fe/features/terminal/status.ts';
import TerminalMarks from '#features/code/fe/features/terminal/TerminalMarks.vue';
import { useStatusSeen } from '#features/code/fe/features/terminal/useStatusSeen.ts';
import type { TerminalStatus } from '#features/terminal/be/types.ts';
import { mount, unmountAll } from '../../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../../_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: {
    dispose: vi.fn(),
    describe: vi.fn(),
    syncProcesses: vi.fn(),
    disposeAll: vi.fn(),
    setCopyOnSelect: vi.fn(),
    setViewSettings: vi.fn(),
  },
}));

/** A record as the backend tells one, working as `codex` and confirmed, but for what a case says of it */
const record = (over: Partial<TerminalStatus> = {}): TerminalStatus => ({
  id: '',
  state: 'working',
  kind: null,
  progress: null,
  app: 'codex',
  title: null,
  message: null,
  changed: 1,
  sinceMs: Date.now(),
  confirmed: 'matched',
  seen: false,
  ...over,
});

let h: CodeSurface;
let hasFocus: ReturnType<typeof vi.spyOn>;

/** A window with two terminals */
beforeEach(async () => {
  hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  h = await startCode();
  await h.listTerminals('t-1', 't-2');
});
afterEach(() => {
  unmountAll();
  h.stop();
  vi.restoreAllMocks();
});

const told = async (terminalId: string, ...statuses: TerminalStatus[]) => {
  h.tell('terminal', { type: 'terminal.STATUS', data: { terminalId, statuses } });
  await nextTick();
};
const look = (terminalId: string) => h.tell('terminal', { type: 'terminal.SEEN', terminalId });
/** The terminals every window was told are looked at, in that order */
const seen = () => h.tellsOf('STATUS_SEEN').map(({ event }) => event.terminalId);

describe('the one record a terminal is marked with', () => {
  it('is what waits for the person, then what failed, what finished, what is working, what is idle', () => {
    const idle = record({ id: 'i', state: 'idle' });
    const working = record({ id: 'w' });
    const done = record({ id: 'd', state: 'done' });
    const failed = record({ id: 'e', state: 'error' });
    const blocked = record({ id: 'b', state: 'blocked', kind: 'question' });
    expect(statusToShow([idle, working, done, failed, blocked])?.id).toBe('b');
    expect(statusToShow([idle, working, done, failed])?.id).toBe('e');
    expect(statusToShow([idle, working, done])?.id).toBe('d');
    expect(statusToShow([idle, working])?.id).toBe('w');
    expect(statusToShow([idle])?.id).toBe('i');
    expect(statusToShow([])).toBeUndefined();
    expect(statusToShow(undefined)).toBeUndefined();
  });

  it('is not something the person has already looked at, but for what still waits for them', () => {
    const over = record({ id: 'd', state: 'done', seen: true });
    expect(statusToShow([over])).toBeUndefined();
    expect(statusToShow([over, record({ id: 'w' })])?.id).toBe('w');
    expect(statusToShow([record({ id: 'b', state: 'blocked', seen: true }), record({ id: 'w' })])?.id).toBe('b');
  });

  it('says what it is in a few words, and for how long', () => {
    expect(statusSays(record({ state: 'blocked', kind: 'permission' }))).toBe('Needs your permission');
    expect(statusSays(record({ state: 'blocked', kind: 'question' }))).toBe('Has a question');
    expect(statusSays(record({ state: 'blocked', kind: 'auth' }))).toBe('Needs you to sign in');
    expect(statusSays(record({ state: 'blocked' }))).toBe('Waiting for you');
    const states = ['idle', 'working', 'done', 'error'] as const;
    expect(states.map((state) => statusSays(record({ state })))).toEqual(['Idle', 'Working', 'Done', 'Failed']);
    const times = [0, 4_999, 5_000, 59_999, 60_000, 3_599_999, 3_600_000, 86_400_000];
    expect(times.map((ms) => waited(0, ms))).toEqual(['now', 'now', '5 s', '59 s', '1 min', '59 min', '1 h', '1 d']);
    expect(statusTitle(record({ state: 'blocked', kind: 'permission', message: 'Apply?', progress: 40, sinceMs: 0 }), 240_000)).toBe(
      'codex · Needs your permission · Apply?, 40%, for 4 min',
    );
    expect(statusTitle(record({ confirmed: 'mismatched', sinceMs: 0 }), 0)).toBe(
      'codex · Working — from a different program than the one running now',
    );
  });
});

describe("a terminal's status on the window", () => {
  const statuses = (terminalId: string) => {
    const { terminals } = (h.child('terminal') as { data: { terminals: { id: string; statuses?: TerminalStatus[] }[] } }).data;
    return terminals.find(({ id }) => id === terminalId)?.statuses;
  };

  it('replaces what the window held, whole', async () => {
    await told('t-1', record(), record({ id: 'build', state: 'done' }));
    expect(statuses('t-1')?.map((status) => status.id)).toEqual(['', 'build']);
    expect(statuses('t-2'), 'another terminal is untouched').toEqual([]);
    const idle = record({ state: 'idle' });
    await told('t-1', idle);
    expect(statuses('t-1')).toEqual([idle]);
    await told('t-1');
    expect(statuses('t-1')).toBeUndefined();
  });

  it('says so to every window when the person looks at what wanted them, and only then', async () => {
    await told('t-1', record(), record({ id: 'i', state: 'idle' }));
    look('t-1');
    expect(seen(), 'nothing was waiting to be looked at').toEqual([]);
    await told('t-1', record({ state: 'done', seen: true }), record({ id: 'b', state: 'blocked', seen: true }));
    look('t-1');
    expect(seen(), 'they have already looked at these').toEqual([]);

    await told('t-1', record({ state: 'done', changed: 2 }));
    look('t-2');
    expect(seen(), 'they looked at another terminal').toEqual([]);
    look('t-1');
    expect(seen()).toEqual(['t-1']);

    await told('t-2', record({ state: 'blocked' }));
    look('t-2');
    expect(seen()).toEqual(['t-1', 't-2']);
  });
});

describe('a terminal on screen', () => {
  /** Draws what shows a terminal, as a tab or the panel does */
  const show = (terminalId: string) =>
    mount(
      {
        setup() {
          useStatusSeen(() => terminalId);
          return () => null;
        },
      },
      {},
      (app) => provide(app, h.sys),
    );

  it('is looked at when what wants the person arrives while the window has the focus', async () => {
    hasFocus.mockReturnValue(true);
    await show('t-1');
    await told('t-1', record());
    expect(seen(), 'working wants nobody').toEqual([]);
    await told('t-1', record({ state: 'done', changed: 2 }));
    expect(seen()).toEqual(['t-1']);
  });

  it('is not looked at behind another window, until this one comes to the front', async () => {
    await show('t-1');
    await told('t-1', record({ state: 'error' }));
    expect(seen(), 'on screen is not looked at').toEqual([]);
    hasFocus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(seen()).toEqual(['t-1']);
  });

  it('says nothing of a terminal it is not showing, or once it is gone from the screen', async () => {
    hasFocus.mockReturnValue(true);
    await show('t-1');
    await told('t-2', record({ state: 'done' }));
    window.dispatchEvent(new Event('focus'));
    expect(seen()).toEqual([]);

    unmountAll();
    await told('t-1', record({ state: 'done' }));
    window.dispatchEvent(new Event('focus'));
    expect(seen()).toEqual([]);
  });
});

describe('the marks beside the name of a terminal', () => {
  beforeEach(() => mount(TerminalMarks, { terminalId: 't-1' }, (app) => provide(app, h.sys)));

  /** What each says to whoever points at it, or can't see it */
  const marks = () => [...document.querySelectorAll('[role="img"]')].map((mark) => mark.getAttribute('aria-label'));
  /** What the terminal's program did that is not on its screen */
  const did = async (what: 'BELL' | 'NOTIFIED' | 'PROGRESS' | 'KEPT', more: object = {}, terminalId = 't-1') => {
    h.tell('terminal', { type: `terminal.${what}`, data: { terminalId, ...more } });
    await nextTick();
  };
  const progress = (state: NonNullable<TerminalActivity['progress']>['state'] | 'none', percent: number | null = null) =>
    did('PROGRESS', { state, percent });

  it('are none where there is nothing to say, whatever another terminal does', async () => {
    await told('t-2', record());
    await did('BELL', {}, 't-2');
    expect(marks()).toEqual([]);
  });

  it('say what its programs are doing, and for how long', async () => {
    await told('t-1', record({ state: 'blocked', kind: 'permission', sinceMs: Date.now() - 250_000 }));
    expect(marks()).toEqual(['codex · Needs your permission, for 4 min']);
    for (const [state, says] of [
      ['idle', 'Idle'],
      ['working', 'Working'],
      ['done', 'Done'],
      ['error', 'Failed'],
    ] as const) {
      await told('t-1', record({ state }));
      expect(marks()).toEqual([`codex · ${says}`]);
    }
    await told('t-1', record({ state: 'blocked', confirmed: 'mismatched' }));
    expect(marks()).toEqual(['codex · Waiting for you — from a different program than the one running now']);
  });

  it('say how far along one is, until it says no more of it', async () => {
    await progress('running', 40);
    expect(marks()).toEqual(['Working, 40% done']);
    expect(document.body.textContent).toContain('40%');
    await progress('paused', 40);
    expect(marks()).toEqual(['Paused, 40% done']);
    await progress('error');
    expect(marks()).toEqual(['Error']);
    await progress('none');
    expect(marks()).toEqual([]);
  });

  it('say that it rang or what it told, until the person looks', async () => {
    await did('BELL', { bellId: '1' });
    expect(marks()).toEqual(['Rang the bell']);
    await did('NOTIFIED', { notificationId: '2', title: 'Build', body: 'is ready' });
    expect(marks()).toEqual(['Build — is ready']);
    look('t-1');
    await nextTick();
    expect(marks()).toEqual([]);
  });

  it('say that it outlasts the app', async () => {
    await did('KEPT', { kept: true });
    expect(marks()).toEqual(['Keeps running after apack quits']);
    await did('KEPT', { kept: false });
    expect(marks()).toEqual([]);
  });
});
