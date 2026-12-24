// The window's one key handler: which command a press runs, and which presses it leaves to whatever listens after it.
// Where the focus is decides some of it, which takes a document: that half is the renderer's `window-palette.spec.ts`.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { HotkeyEvent, Surface } from '@apackdev/sdk/fe';
import { primaryModifierIsMeta, type Shortcut } from '@apackdev/sdk/utils/pure';
import { createShell, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell } from './fakes.ts';

let app: ShellRuntime;
let shell: ReturnType<typeof fakeShell>;
let window: EventTarget;
/** What the surfaces were sent */
let heard: [event: string, surface: string][];

/** What main is told of the keys a page of the browser leaves to the window, and tells of those pressed over one */
let page: { shortcuts: readonly Shortcut[]; told: number; press(shortcut: Shortcut, isRepeat?: boolean): void };

type Heard =
  | { type: 'NEW' }
  | { type: 'NEXT' }
  | { type: 'STOP' }
  | { type: 'START' }
  | { type: 'CLOSE' }
  | { type: 'OPEN_TAB'; tab?: string };

/** A surface that holds the tab open in it, and records the rest of what it hears; `HOTKEY` is a key that came the old way */
function surface(id: string): Surface {
  const record = ({ type }: { type: string }) => void heard.push([type, id]);
  const machine = state<{ data: { tab: string | undefined } }, Heard | HotkeyEvent>()({
    data: { tab: undefined },
    on: {
      NEW: record,
      NEXT: record,
      STOP: record,
      START: record,
      CLOSE: record,
      OPEN_TAB: ({ tab }) => ({ data: { tab } }),
      HOTKEY_PRESSED: ({ key }) => void heard.push([`HOTKEY ${key}`, id]),
    },
  });
  return { id, label: id, icon: 'Zap', state: machine, canvas: {} } as unknown as Surface;
}

/** Presses `shortcut`, or lets go of it; whether something took the press. `isTaken`: what has the focus did, before the window */
function press(shortcut: Shortcut, { type = 'keydown', repeat = false, isTaken = false } = {}): boolean {
  const [key, ...modifiers] = shortcut.split('+').reverse();
  const cmd = modifiers.includes('cmd') && type === 'keydown';
  const keys = {
    key: modifiers.includes('shift') ? key.toUpperCase() : key,
    code: `Key${key.toUpperCase()}`,
    metaKey: cmd && primaryModifierIsMeta(),
    ctrlKey: cmd && !primaryModifierIsMeta(),
    altKey: false,
    shiftKey: modifiers.includes('shift'),
  };
  const event = Object.assign(new Event(type, { cancelable: true }), keys, { repeat });
  if (isTaken) event.preventDefault();
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const palette: PaletteEntry[] = [
  { id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'NEW' } },
  { id: 'next', title: 'Next card', shortcut: 'cmd+j', repeats: true, event: { type: 'NEXT' } },
  { id: 'close', title: 'Close the tab', shortcut: 'cmd+w', when: 'tab', event: { type: 'CLOSE' } },
];
const dictate: PaletteEntry = {
  id: 'dictate',
  title: 'Dictate',
  shortcut: 'cmd+r',
  everywhere: true,
  event: { type: 'START' },
  released: { type: 'STOP' },
};

beforeEach(() => {
  heard = [];
  window = new EventTarget();
  let pressed: (shortcut: Shortcut, isRepeat: boolean) => void = () => {};
  page = { shortcuts: [], told: 0, press: (shortcut, isRepeat = false) => pressed(shortcut, isRepeat) };
  shell = fakeShell({ surfaces: [surface('mine/board'), surface('mine/notes')] });
  shell.offer({ ref: 'mine/board', palette: [...palette, dictate] });
  const pageKeys = {
    setShortcuts: (shortcuts: readonly Shortcut[]) => Object.assign(page, { shortcuts, told: page.told + 1 }),
    onPressed: (listener: typeof pressed) => {
      pressed = listener;
      return () => {
        pressed = () => {};
      };
    },
    giveBack: vi.fn(),
  };
  app = createShell({ ...shell.options, target: window, pageKeys }).start();
  heard = [];
});
afterEach(() => app.stop());

it('runs a command of the open surface once for each press, and says the press was used', () => {
  expect([press('cmd+n'), press('cmd+n', { repeat: true })]).toEqual([true, true]);
  expect(heard).toEqual([['NEW', 'mine/board']]);
});

it('goes on with what repeats for as long as its keys are held', () => {
  press('cmd+j');
  press('cmd+j', { repeat: true });
  press('cmd+j', { repeat: true });
  expect(heard).toHaveLength(3);
});

it('leaves a press to what listens after it when no command is on those keys here, or the one that is does not apply', () => {
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/notes' });
  expect(press('cmd+n')).toBe(false);
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/board' });
  expect(press('cmd+w')).toBe(false);
  // Neither ran a command: each came the old way, to the surface that was open
  expect(heard).toEqual([
    ['HOTKEY n', 'mine/notes'],
    ['HOTKEY w', 'mine/board'],
  ]);

  app.sendToSurface('mine/board', { type: 'OPEN_TAB', tab: 'first' });
  expect(press('cmd+w')).toBe(true);
  app.sendToSurface('mine/board', { type: 'OPEN_TAB' });
  expect(press('cmd+w')).toBe(false);
  expect(heard.filter(([type]) => type === 'CLOSE')).toEqual([['CLOSE', 'mine/board']]);
});

it('hands keys whose command does not apply to one of another surface that works everywhere', () => {
  shell.offer(
    { ref: 'mine/board', palette },
    { ref: 'mine/notes', palette: [{ id: 'quit', title: 'Close', shortcut: 'cmd+w', everywhere: true, event: { type: 'STOP' } }] },
  );
  press('cmd+w');
  app.sendToSurface('mine/board', { type: 'OPEN_TAB', tab: 'first' });
  press('cmd+w');
  expect(heard).toEqual([
    ['STOP', 'mine/notes'],
    ['CLOSE', 'mine/board'],
  ]);
});

it('takes no key somebody took before it, and none while a shortcut is being recorded', () => {
  press('cmd+n', { isTaken: true });
  app.send({ type: 'PAUSE_SHORTCUTS' });
  expect(press('cmd+n')).toBe(false);
  app.send({ type: 'RESUME_SHORTCUTS' });
  expect(heard).toEqual([]);
  press('cmd+n');
  expect(heard).toHaveLength(1);
});

it.each<[string, () => void]>([
  ['its key', () => press('cmd+r', { type: 'keyup' })],
  [
    'what is held with it, which is all a Mac says of',
    () => window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'MetaLeft', key: 'Meta' })),
  ],
  ['the window', () => window.dispatchEvent(new Event('blur'))],
])('ends what lasts as long as its keys are held when the person lets go of %s', (_what, letGo) => {
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/notes' });
  press('cmd+r');
  press('cmd+r', { repeat: true });
  expect(heard).toEqual([['START', 'mine/board']]);
  letGo();
  letGo();
  expect(heard).toEqual([
    ['START', 'mine/board'],
    ['STOP', 'mine/board'],
  ]);
});

it('runs a command whose keys are pressed over a page of the browser, as over the rest of the window', () => {
  page.press('cmd+n');
  page.press('cmd+n', true);
  page.press('cmd+j', true);
  page.press('cmd+w');
  expect(heard).toEqual([
    ['NEW', 'mine/board'],
    ['NEXT', 'mine/board'],
  ]);
});

it('tells main which keys a page leaves to the window: those that work now, and again only when they are others', () => {
  // The window's own, then the board's. What lasts as long as its keys are held can't be pressed over a page, and Cmd+B is
  // for the page to make a text bold with
  const ofWindow = ['cmd+k', 'cmd+alt+up', 'cmd+alt+down'];
  expect(page.shortcuts).toEqual([...ofWindow, 'cmd+n', 'cmd+j']);
  const { told } = page;
  app.sendToSurface('mine/notes', { type: 'OPEN_TAB', tab: 'first' });
  app.send({ type: 'PAUSE_SHORTCUTS' });
  app.send({ type: 'RESUME_SHORTCUTS' });
  expect(page.told).toBe(told);

  app.sendToSurface('mine/board', { type: 'OPEN_TAB', tab: 'first' });
  expect(page.shortcuts).toEqual([...ofWindow, 'cmd+n', 'cmd+j', 'cmd+w']);
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/notes' });
  expect(page.shortcuts).toEqual(ofWindow);
});

it('leaves to a page what an editor in it does by the same keys', () => {
  const by = (shortcut: Shortcut): PaletteEntry => ({ id: shortcut, title: shortcut, shortcut, everywhere: true, event: { type: 'NEW' } });
  shell.offer({ ref: 'mine/board', palette: [by('cmd+e'), by('cmd+g'), by('ctrl+space')] });
  expect(page.shortcuts).toEqual(['cmd+k', 'cmd+alt+up', 'cmd+alt+down', 'cmd+g']);
  expect(press('cmd+e'), 'over the rest of the window it is a command’s').toBe(true);
});

it('hears nothing once the shell is stopped', () => {
  app.stop();
  expect(press('cmd+n')).toBe(false);
  page.press('cmd+n');
  expect(heard).toEqual([]);
});
