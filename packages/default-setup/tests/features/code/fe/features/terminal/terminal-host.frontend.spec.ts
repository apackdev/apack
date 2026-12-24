// A terminal where it is drawn, in a tab and under the panels: what stands over its rows, what its menu offers and does, and
// that it lets go of the terminal and doesn't end it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
// oxlint-disable-next-line apack/terminal-view -- what a view tells a host has its types
import type { CommandRecord } from '@apackdev/terminal-view';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { terminalPool } from '#features/code/fe/utils/terminal-pool.ts';
import { button } from '../../../../../_support/page.ts';
import { choose, pressButton } from '../../_support/on-screen.ts';
import { showTerminal } from '../../_support/terminals.ts';
import { lastView } from '../../_support/terminal-view.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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
/** Has the shell mark these, which the view holds before it tells of them */
async function marks(...commands: CommandRecord[]) {
  lastView().commands = commands;
  lastView().options.onCommands?.(commands);
  await nextTick();
}

describe('the commands that were run in a terminal', () => {
  const rows = () => [...page().querySelectorAll('ul[aria-label="Commands"] > li')].map((row) => row as HTMLElement);
  const says = (row: HTMLElement) => [...row.querySelectorAll('span')].map((part) => part.textContent!.trim()).join(' ');
  const actions = (row: HTMLElement) =>
    [...row.querySelectorAll('button')].map((one) => `${one.getAttribute('aria-label')}${one.disabled ? ' (off)' : ''}`);
  const press = async (row: HTMLElement, name: string) => {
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

  it('have their output copied or hidden and are run again, and what is hidden stays so while another tab is in front', async () => {
    const h = await showTerminal({}, { listsCommands: true });
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }), command(2, 'make', { kind: 'exited', code: 2 }));
    await pressButton('Commands (2)');

    await press(rows()[0]!, 'Copy output');
    await press(rows()[0]!, 'Run again');
    await press(rows()[1]!, 'Hide output');
    expect(lastView().copiedCommands).toEqual([2]);
    expect(lastView().typed).toEqual(['make\r']);
    expect(lastView().folds).toEqual([{ first: 1, last: 8 }]);

    h.hide();
    await h.show();
    await pressButton('Commands (2)');
    await press(rows()[1]!, 'Show output');
    expect(lastView().folds).toEqual([]);
  });

  it('are not listed under the panels, where there is no room for them', async () => {
    await showTerminal();
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }));
    expect(page().textContent).not.toContain('Commands');
  });
});

describe('the menu of a terminal', () => {
  const ALWAYS = ['Paste', 'Select all', 'Clear', 'Find…', 'Copy last command output'];

  it('offers what can be done with it as it is now', async () => {
    const h = await showTerminal();
    expect(await h.menu()).toEqual([...ALWAYS, 'Restart terminal', 'Close terminal']);
    expect(byRole('menu', 'Actions for tmp')).toBeTruthy();
    expect(byRole('menuitem', 'Copy last command output').getAttribute('aria-disabled')).toBe('true');
    await choose('Select all');

    lastView().reportSelection(true);
    await marks(command(1, 'ls', { kind: 'exited', code: 0 }));
    await h.list({ ...h.info, recorded: true });
    expect(await h.menu()).toEqual(['Copy', ...ALWAYS, 'Keep running after apack quits', 'Rewind…', 'Restart terminal', 'Close terminal']);
    expect(byRole('menuitem', 'Copy last command output').getAttribute('aria-disabled')).toBeNull();
    await choose('Copy');
    expect(lastView().copies).toBe(1);

    // One on another machine is kept by the broker there, and nothing is recorded of it here
    await h.list({ ...h.info, kept: true, target: { id: 'tt_1', label: 'devbox', key: 'aaaaaaaaaaaa' } });
    expect((await h.menu()).slice(-3)).toEqual(['Stop when apack quits', 'Restart terminal', 'Close terminal']);
    await choose('Clear');

    // Its shell has ended, so nothing is left to keep, and what it printed can still be gone back to
    await h.list({ ...h.info, recorded: true, active: false, exited: { code: 0 } });
    expect((await h.menu()).slice(-3)).toEqual(['Rewind…', 'Restart terminal', 'Close terminal']);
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
    expect(await does('Close terminal')).toEqual([[to, { type: 'CLOSE', terminalId }]]);
  });

  it('pastes what is on the clipboard, as a paste', async () => {
    const readText = vi.fn(async () => 'one\ntwo');
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { readText } }));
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
