// The palette as the shell has it: when it opens and what it lists then, and what becomes of a choice. A window draws it,
// and says when it is gone from the screen; that a choice waits for that is what these hold
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { Surface } from '@apackdev/sdk/fe';
import { createShell, PALETTE_COMMAND, type PaletteChoice, type ShellRuntime } from '../../../../../src/fe/index.ts';
import { fakeShell } from '../fakes.ts';

let app: ShellRuntime;
let shell: ReturnType<typeof fakeShell>;
/** What the surfaces were sent, each with the surface that was open then */
let heard: [event: string, surface: string, open: string][];
const giveBack = vi.fn();

const shown = () => app.read()!.data;
/** The commands of the surfaces, beside what the window does itself */
const listed = () => shown().palette.commands.flatMap(({ surface, title }) => (surface.startsWith('host/') ? [] : [title]));
const command = (title: string) => shown().palette.commands.find((one) => one.title === title)!;
const choose = (choice: PaletteChoice) => app.send({ type: 'CHOOSE', choice });
/** What a window says once the dialog has left the screen, and given back the focus */
const gone = () => app.send({ type: 'PALETTE_CLOSED' });

type Heard = { type: 'NEW' } | { type: 'STOP' } | { type: 'SHOW'; id: string } | { type: 'OPEN_TAB'; tab?: string };

/** A surface whose machine records what it is asked for, and holds the tab that is open in it */
function surface(id: string): Surface {
  const record = ({ type }: { type: string }) => void heard.push([type, id, shown().activeSurfaceId]);
  const machine = state<{ data: { tab: string | undefined; tabs: string[] } }, Heard>()({
    data: { tab: undefined, tabs: [] },
    on: {
      NEW: record,
      STOP: record,
      SHOW: record,
      OPEN_TAB: ({ tab }) => ({ data: { tab, tabs: tab ? [tab] : [] } }),
    },
  });
  return { id, label: id, icon: 'Zap', state: machine, canvas: {} } as unknown as Surface;
}

const NEW: PaletteEntry = { id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'NEW' } };
const STOP: PaletteEntry = { id: 'stop', title: 'Stop everything', everywhere: true, event: { type: 'STOP' } };

beforeEach(() => {
  heard = [];
  giveBack.mockClear();
  shell = fakeShell({ surfaces: [surface('mine/notes'), surface('mine/board'), surface('mine/maps')] });
  shell.offer({ ref: 'mine/board', label: 'Board', palette: [NEW, STOP], isSearched: true });
  app = createShell({ ...shell.options, pageKeys: { setShortcuts() {}, onPressed: () => () => {}, giveBack } }).start();
});
afterEach(() => app.stop());

/** The window is connected to a backend whose person has been shown around, or hasn't */
function connect({ hasOnboarded = true } = {}) {
  shell.client.connect();
  shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded, surfaceVisibility: {} } });
}
const open = () => {
  connect();
  app.send({ type: 'OPEN_PALETTE' });
};

it('opens once the window is connected, and not over what a new person is shown first', () => {
  app.send({ type: 'OPEN_PALETTE' });
  expect(shown().palette.isOpen).toBe(false);
  connect({ hasOnboarded: false });
  app.send({ type: 'OPEN_PALETTE' });
  expect(shown().palette.isOpen).toBe(false);
  app.send({ type: 'ONBOARDING_COMPLETE' });
  app.send({ type: 'OPEN_PALETTE' });
  expect([shown().palette.isOpen, listed()]).toEqual([true, ['New card', 'Stop everything']]);
});

it('opens on what one feature finds where that is named, and on everything where it is not searched', () => {
  connect();
  const openWithin = (within: string) => {
    app.send({ type: 'OPEN_PALETTE', within });
    return shown().palette.within;
  };
  expect(openWithin('mine/board')).toEqual({ ref: 'mine/board', label: 'Board' });
  expect(openWithin('mine/notes')).toBeUndefined();
});

it('lists what applies as it opens: a command that asks after what its surface holds only once that is there', () => {
  shell.offer({
    ref: 'mine/board',
    palette: [
      { id: 'close', title: 'Close the tab', when: 'tab', event: { type: 'STOP' } },
      { id: 'close-all', title: 'Close every tab', when: 'tabs', event: { type: 'STOP' } },
      { id: 'typo', title: 'Asks after what no surface holds', when: 'tba', event: { type: 'STOP' } },
    ],
  });
  open();
  expect(listed()).toEqual([]);
  app.sendToSurface('mine/board', { type: 'OPEN_TAB', tab: 'first' });
  app.send({ type: 'CLOSE_PALETTE' });
  app.send({ type: 'OPEN_PALETTE' });
  expect(listed()).toEqual(['Close the tab', 'Close every tab']);
});

it('opens the surface of the command that was chosen and sends it the event, once the palette is gone', () => {
  open();
  choose({ kind: 'command', command: command('New card') });
  expect([shown().palette.isOpen, shown().activeSurfaceId, heard]).toEqual([false, 'mine/notes', []]);
  gone();
  expect(heard).toEqual([['NEW', 'mine/board', 'mine/board']]);
  gone();
  expect(heard).toHaveLength(1);
});

it('does what is chosen, of a command that works everywhere, wherever the person is', () => {
  open();
  choose({ kind: 'command', command: command('Stop everything') });
  gone();
  expect(heard).toEqual([['STOP', 'mine/board', 'mine/notes']]);
});

it('shows what was found in the surface it is of, by the name its pack has for it', () => {
  open();
  choose({
    kind: 'hit',
    source: { ref: 'mine/cards', label: 'Cards' },
    hit: { id: '1', title: 'A card', surface: 'board', open: { type: 'SHOW', id: '1' } },
  });
  gone();
  expect(heard).toEqual([['SHOW', 'mine/board', 'mine/board']]);
});

it('goes to what needs the person', () => {
  open();
  const value = [{ id: '1', reason: 'question', title: 'A card', since: 0, open: { type: 'SHOW', id: '1' } }] as const;
  app.send({ type: 'ATTENTION_LISTED', from: 'mine/board', label: 'Board', update: { ok: true, value, commit: 0 } });
  choose({ kind: 'attention', item: shown().attention[0] });
  gone();
  expect(heard).toEqual([['SHOW', 'mine/board', 'mine/board']]);
});

it('goes to a surface, and counts that and each command chosen, but nothing found', () => {
  open();
  choose({ kind: 'surface', surface: 'mine/board' });
  gone();
  expect(shown().activeSurfaceId).toBe('mine/board');
  app.send({ type: 'OPEN_PALETTE' });
  choose({ kind: 'command', command: command('New card') });
  gone();
  app.send({ type: 'OPEN_PALETTE' });
  choose({
    kind: 'hit',
    source: { ref: 'mine/board', label: 'Board' },
    hit: { id: '1', title: 'A card', open: { type: 'SHOW', id: '1' } },
  });
  gone();
  // By its shortcut alone it is found as well as it was, so there is nothing to bring up
  app.send({ type: 'RUN_COMMAND', command: 'mine/board/new' });

  const counted = shell.client.ask.mock.calls.flatMap(([to, name, args]) => (name === 'countUse' ? [[to, args]] : []));
  expect(counted).toMatchObject([
    ['host/application', { key: 'mine/board' }],
    ['host/application', { key: 'mine/board/new' }],
  ]);
});

it('holds what was used before as the host tells it', () => {
  const followed = shell.client.watchView.mock.calls.find(([{ ref, view }]) => ref === 'host/application' && view === 'uses')!;
  followed[1]({ ok: true, value: { 'mine/board': [2, 0] }, commit: 1 });
  expect(shown().uses).toEqual({ 'mine/board': [2, 0] });
});

it('chooses the command whose keys are pressed while it is open, and closes on its own', () => {
  open();
  app.send({ type: 'RUN_COMMAND', command: 'mine/board/new' });
  expect([shown().palette.isOpen, heard]).toEqual([false, []]);
  gone();
  expect(heard).toEqual([['NEW', 'mine/board', 'mine/notes']]);

  app.send({ type: 'RUN_COMMAND', command: PALETTE_COMMAND });
  expect(shown().palette.isOpen).toBe(true);
  app.send({ type: 'RUN_COMMAND', command: PALETTE_COMMAND });
  expect(shown().palette.isOpen).toBe(false);
  gone();
  expect(shown().palette).toEqual({ isOpen: false, commands: [] });
});

it('goes from surface to surface, and shows and hides the side panel, as commands of the window', () => {
  connect();
  const run = (title: string) => {
    app.send({ type: 'OPEN_PALETTE' });
    choose({ kind: 'command', command: command(title) });
    gone();
    return [shown().activeSurfaceId, shown().panelSizes.inspectionWidth > 0];
  };
  // With three, going on isn't the way back
  expect(run('Next surface')).toEqual(['mine/board', true]);
  expect(run('Next surface')).toEqual(['mine/maps', true]);
  expect(run('Previous surface')).toEqual(['mine/board', true]);
  expect(run('Previous surface')).toEqual(['mine/notes', true]);
  expect(run('Show or hide the side panel')).toEqual(['mine/notes', false]);
  expect(run('Show or hide the side panel')).toEqual(['mine/notes', true]);
});

it('gives the keyboard back to the page of the browser it opened over, before what was chosen is done', () => {
  connect();
  app.send({ type: 'RUN_COMMAND', command: PALETTE_COMMAND, inPage: true });
  giveBack.mockImplementationOnce(() => void heard.push(['gave back', '', shown().activeSurfaceId]));
  choose({ kind: 'command', command: command('New card') });
  expect(giveBack).not.toHaveBeenCalled();
  gone();
  expect(heard).toEqual([
    ['gave back', '', 'mine/notes'],
    ['NEW', 'mine/board', 'mine/board'],
  ]);

  app.send({ type: 'OPEN_PALETTE' });
  app.send({ type: 'CLOSE_PALETTE' });
  gone();
  expect(giveBack).toHaveBeenCalledTimes(1);
});

it('stays as it is when a window says it is gone while it is open again', () => {
  open();
  choose({ kind: 'command', command: command('New card') });
  app.send({ type: 'OPEN_PALETTE' });
  gone();
  expect([shown().palette.isOpen, heard]).toEqual([true, []]);
});
