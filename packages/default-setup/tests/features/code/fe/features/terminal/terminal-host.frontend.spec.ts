// A terminal where it is drawn, in a tab and under the panels: what stands over its rows, what its menu offers and does, and
// that it lets go of the terminal and doesn't end it.
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
// oxlint-disable-next-line apack/terminal-view -- what a view tells a host has its types
import type { CommandRecord } from '@apackdev/terminal-view';
import { sessionNumber } from '@apackdev/sdk/fe';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { formatTime } from '@apackdev/ui/format';
import { terminalPool } from '#features/code/fe/utils/terminal-pool.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { button, focused, press } from '../../../../../_support/page.ts';
import { choose, pressButton, writeIn } from '../../_support/on-screen.ts';
import { terminalInfo } from '../../_support/terminal-host.ts';
import { showTerminal, type Given } from '../../_support/terminals.ts';
import { lastView } from '../../_support/terminal-view.ts';

afterEach(() => vi.useRealTimers());

const page = () => document.body;

describe('a terminal that is shown', () => {
  it('is let go of as its place goes, and shown again with what it had', async () => {
    const h = await showTerminal();
    const view = lastView();
    expect(page().contains(view.element)).toBe(true);
    view.reportFollowing(false);

    h.hide();
    expect(terminalPool.isShown(h.info.id)).toBe(false);
    expect(view.disposed, 'going to another tab ended it').toBe(false);
    expect(view.mountedIn, 'it is still mounted, and so still sent what it draws').toBeNull();

    await h.show();
    expect(lastView(), 'it was drawn anew').toBe(view);
    expect(page().contains(view.element)).toBe(true);
    // It was scrolled back when it was left
    expect(byRole('button', 'Scroll to bottom')).toBeTruthy();
  });

  // It is drawn for much that nobody asked for: a tab was gone to, a panel was opened, the backend came back
  it('has the keys only where somebody goes to it', async () => {
    const h = await showTerminal();
    expect(lastView().focused).toBe(0);
    terminalPool.focus(h.info.id);
    expect(lastView().focused).toBe(1);
  });

  it('flashes for a moment as its bell rings', async () => {
    const h = await showTerminal();
    vi.useFakeTimers();
    const isFlashing = () => page().querySelector('[data-bell-flash]')?.contains(lastView().element) ?? false;
    expect(isFlashing()).toBe(false);

    h.tell('terminal', { type: 'terminal.BELL', data: { terminalId: h.info.id, bellId: 'bell-1' } });
    await nextTick();
    expect(isFlashing()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(isFlashing()).toBe(false);
  });

  it('leads back to the end of its output once somebody has scrolled away from it', async () => {
    await showTerminal();
    const leadsBack = () => page().querySelector('[aria-label="Scroll to bottom"]') !== null;
    expect(leadsBack()).toBe(false);
    lastView().reportFollowing(false);
    await nextTick();
    expect(leadsBack()).toBe(true);

    await pressButton('Scroll to bottom');
    expect(lastView().followed).toBe(1);
    expect(leadsBack()).toBe(false);
  });

  it('counts as looked at once it is there, and as soon as somebody presses in it', async () => {
    const done = { id: '', state: 'done', kind: null, app: 'codex', seen: false } as never;
    const h = await showTerminal({ statuses: [done] });
    expect(h.tellsOf('STATUS_SEEN').map(({ event }) => event.terminalId)).toEqual([h.info.id]);
    lastView().element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(h.tellsOf('STATUS_SEEN')).toHaveLength(2);
  });

  it('opens the file that a program named, where it named it', async () => {
    const h = await showTerminal({ cwd: '/work/app' });
    lastView().options.onLink!({ kind: 'path', target: 'src/main.ts:12:5', start: 0, end: 0 } as never, new MouseEvent('click'));
    await h.landed('/work/app/src/main.ts', 'text');
    expect(h.held('/work/app/src/main.ts').goTo).toMatchObject({ line: 12, column: 5 });
  });
});

/** A command that was run, but for what a case says of it */
const command = (id: number, text: string, outcome: CommandRecord['outcome'], more: Partial<CommandRecord> = {}): CommandRecord => ({
  id,
  command: text,
  cwd: null,
  startedMs: 1,
  finishedMs: 2,
  promptLine: 0,
  outputLine: 1,
  endLine: 9,
  outcome,
  ...more,
});
/** Has the shell mark these, which is all that it has marked by then */
async function marks(...commands: CommandRecord[]) {
  lastView().reportCommands(...commands);
  await nextTick();
}

describe('a terminal that somebody opens', () => {
  const NEXT = terminalInfo('term-2');
  const hasKeys = () => lastView().element.contains(document.activeElement);
  const leaveIt = () => (document.activeElement as HTMLElement).blur();

  it.each([
    ['in the panel', {}],
    ['in a tab', { target: 'tab' }],
    ['in a tab, for a command', { target: 'tab', command: 'claude --resume 1' }],
  ])('has the keys as soon as it is there: %s', async (_name, more) => {
    const h = await showTerminal();
    h.tell('terminal', { type: 'terminal.CREATE', ...more });
    await h.latestAsk('CREATE').answer(NEXT);
    await settle();
    expect(lastView().session).toBe(sessionNumber(NEXT.session!));
    expect(hasKeys()).toBe(true);
  });

  it('leaves them where they are for a script in the panel, and once somebody has gone on elsewhere', async () => {
    const h = await showTerminal();
    h.tell('terminal', { type: 'terminal.CREATE', command: 'npm test' });
    await h.latestAsk('CREATE').answer(NEXT);
    await settle();
    expect(lastView().session).toBe(sessionNumber(NEXT.session!));
    expect(hasKeys()).toBe(false);

    h.tell('terminal', { type: 'terminal.CREATE' });
    page().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    const third = terminalInfo('term-3');
    await h.latestAsk('CREATE').answer(third);
    await settle();
    expect(lastView().session).toBe(sessionNumber(third.session!));
    expect(hasKeys()).toBe(false);
  });

  it('has them where it is moved to, and where another shell starts in it', async () => {
    const h = await showTerminal();
    h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: h.info.id });
    await settle();
    expect(hasKeys()).toBe(true);
    leaveIt();
    h.send({ type: 'MOVE_TERMINAL_TO_PANEL', terminalId: h.info.id });
    await settle();
    expect(hasKeys()).toBe(true);

    leaveIt();
    await h.menu();
    await choose('Restart terminal');
    h.tell('terminal', { type: 'terminal.RESTARTED', data: { ...h.info, session: '9001-1700000000000' } });
    await settle();
    expect(lastView().session).toBe(9001);
    expect(hasKeys()).toBe(true);
  });

  it('has none once it comes to be shown, where it was restarted while nobody saw it', async () => {
    const h = await showTerminal();
    await h.list(h.info, NEXT);
    h.tell('terminal', { type: 'terminal.RESTART', terminalId: NEXT.id });
    h.tell('terminal', { type: 'terminal.CLOSED', data: { terminalId: h.info.id } });
    await settle();
    expect(lastView().session).toBe(sessionNumber(NEXT.session!));
    expect(hasKeys()).toBe(false);
  });
});

describe('the keys of a terminal that is closed', () => {
  const OTHERS = [terminalInfo('term-2'), terminalInfo('term-3')];
  const isTypedIn = () => [first, ...OTHERS].map(({ id }) => terminalPool.isTypedIn(id));
  let first: TerminalInfo;

  /** Three terminals, of which the first is drawn and typed in: in the panel, or each in a tab */
  async function typing({ inTabs = false, confirm = true, settings }: { inTabs?: boolean } & Given = {}) {
    const h = await showTerminal({}, { confirm, settings });
    first = h.info;
    await h.list(first, ...OTHERS);
    if (inTabs) for (const { id } of [...OTHERS, first]) h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: id });
    await settle();
    terminalPool.focus(first.id);
    expect(isTypedIn()).toEqual([true, false, false]);
    return {
      ...h,
      close: async (...ids: string[]) => {
        h.tell('terminal', { type: 'terminal.CLOSE', ids });
        await settle();
        for (const terminalId of ids) h.tell('terminal', { type: 'terminal.CLOSED', data: { terminalId } });
        await settle();
      },
    };
  }

  it('go to the one that is drawn in its place', async () => {
    const { close } = await typing();
    await close(first.id);
    expect(isTypedIn()).toEqual([false, true, false]);
    await close(OTHERS[0]!.id, OTHERS[1]!.id);
    expect(isTypedIn(), 'none is left').toEqual([false, false, false]);
    expect(document.activeElement).toBe(document.body);
  });

  it('go to the one of the tab that is in front then', async () => {
    const { close } = await typing({ inTabs: true });
    await close(first.id);
    expect(isTypedIn()).toEqual([false, false, true]);
  });

  it('go there too where the terminal only leaves its tab, and runs on', async () => {
    const { send } = await typing({ inTabs: true, settings: { closeOnTabClose: false } });
    send({ type: 'CLOSE_ACTIVE_TAB' });
    await settle();
    expect(isTypedIn()).toEqual([false, false, true]);
  });

  it('go there too where the question took them', async () => {
    const said = Promise.withResolvers<boolean>();
    const { close } = await typing({
      confirm: () => {
        (document.activeElement as HTMLElement).blur();
        return said.promise;
      },
    });
    said.resolve(true);
    await close(first.id);
    expect(isTypedIn()).toEqual([false, true, false]);
  });

  it('stay with whoever was elsewhere as it closed', async () => {
    const { close } = await typing();
    const field = page().appendChild(document.createElement('input'));
    field.focus();
    await close(first.id);
    expect(lastView().session, 'the next is drawn').toBe(sessionNumber(OTHERS[0]!.session!));
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});

describe('a recording of a terminal', () => {
  const RECORDING = { terminalId: 'term-1', session: '909-1700000000000', first: 1_000, last: 9_000 };
  /** A terminal, and what it printed opened to look back through */
  const lookingBack = async () => {
    const h = await showTerminal({ recorded: true, customTitle: 'build' });
    const terminal = lastView();
    terminalPool.focus(h.info.id);
    await h.menu();
    await choose('Rewind…');
    await h.latestAsk('REWIND').answer(RECORDING);
    await settle();
    return { h, terminal, recording: lastView() };
  };
  const place = () => page().querySelector('[aria-label="Recording of build"]');
  const moment = () => byRole('slider', 'Time in the recording') as HTMLInputElement;

  it('is drawn over the terminal, which nobody types in meanwhile', async () => {
    const { terminal, recording } = await lookingBack();
    expect(recording.session).toBe(909);
    expect(place()?.contains(recording.element)).toBe(true);
    expect(place()?.contains(terminal.element)).toBe(false);
    expect(terminal.mountedIn?.closest('[inert]')).not.toBeNull();
    expect(focused(), 'the arrows go through it').toBe('Time in the recording');
  });

  it('is gone through by its slider, which reaches both of its ends and says the time', async () => {
    const { h } = await lookingBack();
    expect([moment().min, moment().max, moment().value]).toEqual(['1000', '9000', '9000']);
    expect(moment().getAttribute('aria-valuetext')).toBe(formatTime(9_000, { seconds: true }));
    await writeIn(moment(), '3000');
    expect(h.latestAsk('REWIND_SEEK').event).toMatchObject({ session: RECORDING.session, at: 3_000 });
    expect(moment().getAttribute('aria-valuetext')).toBe(formatTime(3_000, { seconds: true }));
  });

  it('goes back to the terminal, with the keys, and is closed', async () => {
    const { h, terminal, recording } = await lookingBack();
    await pressButton('Back to now');
    expect(place()).toBeNull();
    expect(recording.disposed).toBe(true);
    expect(h.tellsOf('REWIND_CLOSE').map(({ event }) => event.session)).toEqual([RECORDING.session]);
    expect(terminal.mountedIn?.closest('[inert]')).toBeNull();
    expect(terminal.element.contains(document.activeElement)).toBe(true);
  });

  it.each(['its slider', 'what it draws'])('is left with Escape, from %s', async (from) => {
    const { h, terminal, recording } = await lookingBack();
    if (from === 'what it draws') recording.element.querySelector('textarea')!.focus();
    await press('Escape');
    expect(place()).toBeNull();
    expect(terminal.element.contains(document.activeElement)).toBe(true);
    expect(h.tellsOf('REWIND_CLOSE')).toHaveLength(1);
  });

  it('gives Tab to no program, so that it goes on from what is drawn', async () => {
    const { recording } = await lookingBack();
    const toProgram = vi.fn<(key: string) => void>();
    recording.element.addEventListener('keydown', ({ key }) => toProgram(key));
    recording.element.querySelector('textarea')!.focus();
    await press('Tab');
    await press('Tab', { shiftKey: true });
    await press('a');
    expect(toProgram.mock.calls).toEqual([['a']]);
  });

  it('is closed with the terminal that it covers, as another tab is gone to', async () => {
    const { h, recording } = await lookingBack();
    h.hide();
    expect(recording.disposed).toBe(true);
    expect(h.tellsOf('REWIND_CLOSE')).toHaveLength(1);
  });

  it('has a menu and a find bar of its own', async () => {
    const { h, terminal, recording } = await lookingBack();
    expect(await h.menu()).toEqual(['Select all', 'Find…', 'Back to now']);
    await choose('Find…');
    await writeIn(byRole('searchbox', 'Find in terminal'), 'word');
    expect(recording.searches.at(-1)).toBe('word');
    expect(terminal.searches).toEqual([]);
    // Escape is the bar's while it has the keys, and closes nothing else
    await press('Escape');
    expect(place()?.querySelector('[role="search"]')).toBeNull();
    expect(place()).not.toBeNull();
  });

  it('says that its connection was lost, in its own name', async () => {
    const { h } = await lookingBack();
    h.streams.at(-1)!.drop();
    await settle();
    expect(place()?.textContent).toContain('The connection to this recording was lost.');
  });
});

describe('the commands that were run in a terminal', () => {
  const rows = () => [...page().querySelectorAll('ul[aria-label="Commands"] > li')].map((row) => row as HTMLElement);
  const says = (row: HTMLElement) => [...row.querySelectorAll('span')].map((part) => part.textContent!.trim()).join(' ');
  const actions = (row: HTMLElement) =>
    [...row.querySelectorAll('button')].map((one) => `${one.getAttribute('aria-label')}${one.disabled ? ' (off)' : ''}`);
  const pressIn = async (row: HTMLElement, name: string) => {
    row.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!.click();
    await settle();
  };

  it('are listed in a tab, the newest first, each with how it ended', async () => {
    await showTerminal({}, { listsCommands: true });
    expect(page().textContent).not.toContain('Commands');
    await marks(
      command(1, 'ls', { kind: 'exited', code: 0 }),
      command(2, 'make', { kind: 'exited', code: 2 }),
      command(3, 'sh', { kind: 'claimed', code: null }),
      command(4, 'sh -c x', { kind: 'claimed', code: 1 }),
      command(5, 'top', { kind: 'unknown', reason: 'abandoned' } as never),
      command(6, 'npm run dev', { kind: 'running' }, { endLine: null }),
      command(7, 'x', { kind: 'exited', code: 0 }, { command: null, outputLine: null }),
    );
    expect(rows(), 'the list covers the terminal before anybody asked for it').toEqual([]);

    await pressButton('Commands (7)');
    expect(button('Commands (7)').getAttribute('aria-expanded')).toBe('true');
    expect(rows().map(says)).toEqual([
      'Unknown command Exit code 0',
      'npm run dev Running',
      'top Unknown status',
      'sh -c x Exit code 1 (unverified)',
      'sh Finished',
      'make Exit code 2',
      'ls Exit code 0',
    ]);
    // What there is nothing of can't be copied, run again or hidden
    expect(actions(rows()[0]!)).toEqual(['Copy output (off)', 'Run again (off)', 'Hide output (off)']);
    expect(actions(rows()[1]!)).toEqual(['Copy output', 'Run again', 'Hide output (off)']);
    expect(actions(rows()[6]!)).toEqual(['Copy output', 'Run again', 'Hide output']);
  });

  it('are listed as each comes, and say how it ended once it has', async () => {
    await showTerminal({}, { listsCommands: true });
    const [ls, make] = [command(1, 'ls', { kind: 'exited', code: 0 }), command(2, 'make', { kind: 'running' })];
    await marks(ls);
    await pressButton('Commands (1)');
    await marks(ls, make);
    expect(rows().map(says)).toEqual(['make Running', 'ls Exit code 0']);
    await marks(ls, { ...make, outcome: { kind: 'exited', code: 2 } });
    expect(rows().map(says)).toEqual(['make Exit code 2', 'ls Exit code 0']);
  });

  it('have their output copied or hidden and are run again, and what is hidden stays so while another tab is in front', async () => {
    // Its shell is one that a carriage return alone sends nothing to, as Windows' own is
    const h = await showTerminal({ submit: '\r\n' }, { listsCommands: true });
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }), command(2, 'make', { kind: 'exited', code: 2 }));
    await pressButton('Commands (2)');

    await pressIn(rows()[0]!, 'Copy output');
    await pressIn(rows()[0]!, 'Run again');
    await pressIn(rows()[1]!, 'Hide output');
    expect(lastView().copiedCommands).toEqual([2]);
    expect(h.tellsOf('INPUT').map(({ event }) => [event.terminalId, event.data])).toEqual([[h.info.id, 'make\r\n']]);
    expect(lastView().followed, 'what it prints is out of sight').toBe(1);
    expect(lastView().folds).toEqual([{ first: 1, last: 8 }]);

    h.hide();
    await h.show();
    await pressButton('Commands (2)');
    await pressIn(rows()[1]!, 'Show output');
    expect(lastView().folds).toEqual([]);
  });

  it('are not listed under the panels, where there is no room for them', async () => {
    await showTerminal();
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }));
    expect(page().textContent).not.toContain('Commands');
  });
});

describe('the find bar of a terminal', () => {
  const field = () => byRole('searchbox', 'Find in terminal') as HTMLInputElement;
  const isOpen = () => page().querySelector('[role="search"]') !== null;
  /** What it says of where the words are */
  const count = () => page().querySelector('[role="search"] [aria-live]')?.textContent?.trim();
  async function opened() {
    const h = await showTerminal();
    await h.menu();
    await choose('Find…');
    return h;
  }

  it('says at which of how many places it is, from the newest up, and whether there may be more', async () => {
    await opened();
    expect(focused(), 'it takes a press before the words can be typed').toBe('Find in terminal');
    lastView().matches = 3;
    await writeIn(field(), 'error');
    expect(count()).toBe('1 of 3');
    await press('Enter');
    expect(count()).toBe('2 of 3');
    await press('Enter', { shiftKey: true });
    await pressButton('Newer');
    expect(count()).toBe('3 of 3');
    await pressButton('Older');
    expect(count()).toBe('1 of 3');

    lastView().matches = 1500;
    await writeIn(field(), 'err');
    expect(count()).toBe('1 of 1000+');
    lastView().matches = 0;
    await writeIn(field(), 'errors');
    expect(count()).toBe('No results');
    // A search that did not look through everything can't say that there are none
    lastView().stoppedShort = true;
    await writeIn(field(), 'errorz');
    expect(count()).toBe('None in recent output');
  });

  it('matches the case once that is asked for', async () => {
    await opened();
    await writeIn(field(), 'Error');
    await pressButton('Match case');
    expect(button('Match case').getAttribute('aria-pressed')).toBe('true');
    await writeIn(field(), 'Errors');
    expect(lastView().searches).toEqual(['', 'Error', 'Error', 'Errors']);
    expect(lastView().matchCases).toEqual([false, false, true, true]);
  });

  it('is opened by its keys too, which lead back to what is written in it while it is open', async () => {
    await showTerminal();
    const pressKeys = async () => {
      lastView().options.onKey!(new KeyboardEvent('keydown', { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true }));
      await settle();
    };
    await pressKeys();
    await writeIn(field(), 'error');
    const { searches } = lastView();
    field().setSelectionRange(5, 5);
    field().blur();

    await pressKeys();
    expect(focused()).toBe('Find in terminal');
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);
    expect(searches, 'it began again at the newest place').toEqual(['', 'error']);
  });

  it('closes with Escape, with nothing left marked and the keys given back to the terminal', async () => {
    await opened();
    await writeIn(field(), 'error');
    const before = lastView().focused;
    await press('Escape');
    expect(isOpen()).toBe(false);
    expect(lastView().searches.at(-1)).toBe('');
    expect(lastView().focused).toBe(before + 1);
  });

  it('is still there after another tab was in front, and does not take the keys then', async () => {
    const h = await opened();
    lastView().matches = 2;
    await writeIn(field(), 'error');
    h.hide();
    await h.show();
    expect([field().value, count()]).toEqual(['error', '1 of 2']);
    expect(focused()).not.toBe('Find in terminal');
  });
});

describe('a paste that could run a command', () => {
  const question = () => page().querySelector<HTMLElement>('[role="alertdialog"]');
  /** What the view asks before it pastes one, and what it is told */
  async function pasted(text: string) {
    const answered = lastView().options.confirmPaste!(text);
    await settle();
    return { answered };
  }

  it('is shown whole, with what it hides written out, and nothing is pasted by pressing Enter at once', async () => {
    await showTerminal();
    const { answered } = await pasted('git status\r\nrm -rf \u0008\u001b[2K~\u007f\tdone\n');
    expect(question()!.querySelector('pre')!.textContent).toBe('git status\nrm -rf \u2408\u241b[2K~\u2421\tdone\n');
    expect(question()!.textContent).toContain('This text has 2 lines, and commands in it may run as soon as you paste it.');
    expect(focused()).toBe('Cancel');
    await pressButton('Paste');
    expect(await answered).toBe(true);
  });

  it.each([
    ['Cancel', () => pressButton('Cancel')],
    ['Escape', () => press('Escape')],
  ])('is not made after %s', async (_name, refuse) => {
    await showTerminal();
    const { answered } = await pasted('one\ntwo');
    await refuse();
    expect(await answered).toBe(false);
    expect(question()).toBeNull();
  });

  it('leaves the keys with the terminal, whatever had them as it was asked about', async () => {
    await showTerminal();
    const other = page().appendChild(document.createElement('button'));
    other.focus();
    const { answered } = await pasted('one\ntwo');
    await pressButton('Paste');
    await answered;
    expect(focused()).toBe('Terminal input');
    other.remove();
  });

  it('is not made where the terminal is taken off the page before anybody answered', async () => {
    const h = await showTerminal();
    const { answered } = await pasted('one\ntwo');
    h.hide();
    expect(await answered).toBe(false);
    expect(question()).toBeNull();
    // Nor does the terminal ask for the keys, where it is shown again
    await h.show();
    expect(focused()).not.toBe('Terminal input');
  });
});

describe('what is said over a terminal', () => {
  /** The line over it, once `text` is in it */
  const line = (text: string) => [...page().querySelectorAll('div')].findLast((one) => one.textContent?.includes(text));
  const DEVBOX = { id: 'tt_1', label: 'devbox', key: 'aaaaaaaaaaaa' } as const;

  it.each([
    ['its shell exited', { exited: { code: 3 } }, 'The shell exited with code 3.'],
    ['its shell is gone, and how is not known', { exited: { code: null } }, 'The shell ended, or the connection to it was lost.'],
    ['its shell never started', { exited: { code: null, unreached: true } }, "Couldn't start the shell."],
    ['its target is not reached', { exited: { code: null, unreached: true }, target: DEVBOX }, 'Not connected to devbox.'],
  ] as const)('is that %s, with a way to restart it', async (_name, now, text) => {
    const h = await showTerminal();
    expect(line('shell'), 'something was said of a shell that runs').toBeUndefined();
    await h.list({ ...h.info, active: false, ...now });
    expect(line(text)).toBeTruthy();
    // What it wrote last stays there to be read
    expect(page().contains(lastView().element)).toBe(true);
    await pressButton('Restart');
    expect(h.latestAsk('RESTART').event).toMatchObject({ terminalId: h.info.id });
  });

  it('is that its connection was lost, with a way to draw it again that ends nothing in it', async () => {
    const h = await showTerminal();
    h.streams.at(-1)!.drop();
    await settle();
    expect(line('The connection to this terminal was lost.')).toBeTruthy();
    await pressButton('Try again');
    expect(h.streams).toHaveLength(2);
    expect(line('The connection to this terminal was lost.')).toBeUndefined();
    expect(h.asksOf('RESTART')).toEqual([]);
  });

  it('is that another shell is in its place, until that was read', async () => {
    const h = await showTerminal();
    h.tell('terminal', { type: 'terminal.RESTARTED', data: { ...h.info, session: '9001-1700000000000', pid: 4242 } });
    await settle();
    expect(line('New shell (pid 4242). The previous session ended.')).toBeTruthy();
    await pressButton('Dismiss');
    expect(line('New shell')).toBeUndefined();
    expect(focused()).toBe('Terminal input');
  });

  it("is that the clipboard couldn't be read, where it was to be pasted", async () => {
    const h = await showTerminal();
    withClipboard(() => Promise.reject(new Error('Document is not focused')));
    await h.menu();
    await choose('Paste');
    expect(line("Couldn't read the clipboard, so nothing was pasted.")).toBeTruthy();
    expect(lastView().pasted).toEqual([]);
  });
});

/** What the clipboard answers with, for the test that calls it */
function withClipboard(readText: () => Promise<string>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'clipboard'));
}

describe('the menu of a terminal', () => {
  const ALWAYS = ['Paste', 'Select all', 'Clear', 'Find…', 'Copy last command output'];

  it('offers what can be done with it as it is now', async () => {
    const h = await showTerminal();
    expect(await h.menu()).toEqual([...ALWAYS, 'Restart terminal', 'Close terminal…']);
    expect(byRole('menu', 'Actions for zsh')).toBeTruthy();
    expect(byRole('menuitem', 'Copy last command output').getAttribute('aria-disabled')).toBe('true');
    await choose('Select all');

    lastView().reportSelection(true);
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }));
    await h.list({ ...h.info, recorded: true });
    expect(await h.menu()).toEqual(['Copy', ...ALWAYS, 'Keep running after apack quits', 'Rewind…', 'Restart terminal', 'Close terminal…']);
    expect(byRole('menuitem', 'Copy last command output').getAttribute('aria-disabled')).toBeNull();
    await choose('Copy');
    expect(lastView().copies).toBe(1);

    // One on another machine is kept by the broker there, and nothing is recorded of it here
    await h.list({ ...h.info, kept: true, target: { id: 'tt_1', label: 'devbox', key: 'aaaaaaaaaaaa' } });
    expect((await h.menu()).slice(-3)).toEqual(['Stop when apack quits', 'Restart terminal', 'Close terminal…']);
    await choose('Clear');

    // Its shell has ended, so nothing is left to keep, and what it printed can still be gone back to
    await h.list({ ...h.info, recorded: true, active: false, exited: { code: 0 } });
    expect((await h.menu()).slice(-3)).toEqual(['Rewind…', 'Restart terminal', 'Close terminal…']);
  });

  it('asks the backend for what is its to do', async () => {
    const h = await showTerminal({ recorded: true });
    const does = async (label: string) => {
      await h.menu();
      h.made.length = 0;
      await choose(label);
      return h.made.map(({ to, event }) => [to, event]);
    };
    const terminalId = h.info.id;
    const to = 'default-setup/terminal';
    expect(await does('Keep running after apack quits')).toEqual([[to, { type: 'KEEP', terminalId, kept: true }]]);
    expect(await does('Rewind…')).toEqual([[to, { type: 'REWIND', terminalId }]]);
    expect(await does('Restart terminal')).toEqual([[to, { type: 'RESTART', terminalId }]]);
  });

  const ASKED = ['Close terminal “zsh”?'];
  it.each([
    ['not where the person says no', { confirm: false }, 'Close terminal…', { closed: [], asked: ASKED }],
    ['once the person agreed', { confirm: true }, 'Close terminal…', { closed: ['term-1'], asked: ASKED }],
    ['at once where the settings say so', { settings: { confirmClose: false } }, 'Close terminal', { closed: ['term-1'], asked: [] }],
  ])('closes it, %s', async (_when, given, label, expected) => {
    const h = await showTerminal({}, given);
    await h.menu();
    await choose(label);
    const closed = h.asksOf('CLOSE').map(({ event }) => event.terminalId);
    expect({ closed, asked: h.prompts.confirmations.map(({ title }) => title) }).toEqual(expected);
  });

  it('copies the output of the last command that ended with some, and offers that only once there is one', async () => {
    const h = await showTerminal();
    const isOffered = async () => {
      await h.menu();
      return byRole('menuitem', 'Copy last command output').getAttribute('aria-disabled') === null;
    };
    await marks(command(1, 'cd app', { kind: 'exited', code: 0 }, { outputLine: null }), command(2, 'npm run dev', { kind: 'running' }));
    expect(await isOffered(), 'one that printed nothing, and one that runs on').toBe(false);
    await marks(command(2, 'npm run dev', { kind: 'exited', code: 130 }), command(3, 'sleep 60', { kind: 'running' }));
    expect(await isOffered()).toBe(true);
    await choose('Copy last command output');
    expect(lastView().selectedOutputs).toEqual([2]);
    expect(lastView().copies).toBe(1);
  });

  it('pastes what is on the clipboard, as a paste', async () => {
    const readText = vi.fn(async () => 'one\ntwo');
    withClipboard(readText);
    const h = await showTerminal();
    await h.menu();
    await choose('Paste');
    expect(lastView().pasted).toEqual(['one\ntwo']);

    readText.mockResolvedValue('');
    await h.menu();
    await choose('Paste');
    expect(lastView().pasted, 'an empty clipboard was pasted').toHaveLength(1);
  });
});
