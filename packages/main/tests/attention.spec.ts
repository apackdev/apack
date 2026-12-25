// What a person is told of what needs them while they are in another app, read as the notifications there are and the count
// on the app's icon.
import type { BrowserWindow as Window } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tellOfAttention } from '../src/modules/attention.ts';
import { openAppWindow } from './app-window.ts';
import { app, BrowserWindow, notifications, resetElectronStub } from './electron-stub.ts';

const openMainWindow = vi.fn<() => Promise<Window>>();
let window: ReturnType<typeof openAppWindow>;

/** What `from` lists now, all of it waiting */
const lists = (from: ReturnType<typeof openAppWindow>, ...titles: string[]) =>
  from.tell(
    'attention:set',
    titles.map((title) => ({ key: `core/${title}`, title, body: 'Has a question' })),
    titles.length,
  );
const shown = () => notifications.shown.map(({ title }) => title);
const left = () => notifications.left.map(({ title }) => title);

beforeEach(() => {
  resetElectronStub();
  openMainWindow.mockReset();
  tellOfAttention(openMainWindow);
  window = openAppWindow();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('tells of each once, however many windows list it and however often', () => {
  const popout = openAppWindow();
  lists(window, 'a');
  lists(popout, 'a');
  lists(window, 'a', 'b');
  expect(notifications.shown).toEqual([
    { title: 'a', body: 'Has a question' },
    { title: 'b', body: 'Has a question' },
  ]);
});

it('tells of nothing that came while the person was in the app, then or later', () => {
  BrowserWindow.focused = window.window;
  lists(window, 'a');
  expect(app.badge).toBe(1);
  BrowserWindow.focused = null;
  lists(window, 'a', 'b');
  expect(shown()).toEqual(['b']);
});

it('takes a notification back once no window lists what it is of, and tells of that no more', () => {
  const popout = openAppWindow();
  lists(window, 'a', 'b');
  lists(popout, 'a');
  lists(window);
  expect(left()).toEqual(['a']);
  popout.close();
  expect(left()).toEqual([]);
  lists(window, 'a');
  expect(shown()).toEqual(['a', 'b']);
});

it('goes to the one that was clicked in the main window, which is opened for it', async () => {
  const main = openAppWindow();
  openMainWindow.mockResolvedValue(main.window as unknown as Window);
  lists(window, 'a', 'b');
  notifications.left[1]!.emit('click');
  await main.hears(1);
  expect(main.told).toEqual([['attention:open', 'core/b']]);
  expect(window.told).toEqual([]);
});

it('says in the log that the window could not be opened', async () => {
  const logged = new Promise((resolve) => vi.spyOn(console, 'error').mockImplementation((...said) => resolve(said)));
  openMainWindow.mockRejectedValue(new Error('No page'));
  lists(window, 'a');
  notifications.left[0]!.emit('click');
  expect(await logged).toEqual(['[attention] The window could not be opened for', 'core/a', new Error('No page')]);
});

it('says in the log why the system showed none', () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  lists(window, 'a');
  notifications.left[0]!.emit('failed', {}, 'Not allowed for this app');
  expect(warned.mock.calls).toEqual([['[notify] The system showed no notification:', 'Not allowed for this app']]);
});

it('counts what waits on the icon, the same things once, and nothing once they are settled or the windows have gone', () => {
  const popout = openAppWindow();
  lists(window, 'a', 'b');
  lists(popout, 'a', 'b');
  expect(app.badge).toBe(2);
  lists(window);
  lists(popout);
  expect(app.badge).toBe(0);
  lists(window, 'c');
  popout.close();
  expect(app.badge).toBe(1);
  window.close();
  expect(app.badge).toBe(0);
});

it('cuts what is too long for a notification, where a bell is refused one', () => {
  window.tell('attention:set', [{ key: 'long', title: 't'.repeat(201), body: 'b'.repeat(5000) }], 1);
  const [{ title, body }] = notifications.shown;
  expect([title, body.length, body.at(-1)]).toEqual([`${'t'.repeat(199)}…`, 1000, '…']);
});

it('shows nothing where the system can’t, nor in a run whose windows are not to be seen', () => {
  notifications.supported = false;
  lists(window, 'a');
  notifications.supported = true;
  vi.stubEnv('PLAYWRIGHT_TEST', 'true');
  lists(window, 'a', 'b');
  expect([shown(), app.badge]).toEqual([[], 2]);
});
