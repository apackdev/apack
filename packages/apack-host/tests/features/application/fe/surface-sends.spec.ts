// What reaches the surfaces of a window: what the backend tells one goes to it in every window that hears it, and what is
// sent from a window (`sendToSurface`) to that window's own. What reaches no surface is said, with who sent it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import type { Surface, SurfaceLifecycleEvent } from '@apackdev/sdk/fe';
import { createShell } from '../../../../src/fe/index.ts';
import { fakeShell, settle } from './fakes.ts';

const FLOWS = 'default-setup/flows';
const THREADS = 'default-setup/threads';

/** What each window's surfaces heard, in order */
let heard: Array<{ window: string; surface: string; type: string }>;

function recording(id: string, window: string): Surface {
  const record = ({ type }: { type: string }) => {
    heard.push({ window, surface: id, type });
  };
  const s = state<{}, SurfaceLifecycleEvent | { type: 'SELECT_ARTIFACT' }>()({
    on: { SURFACE_STARTED: record, SURFACE_ACTIVATED: record, SELECT_ARTIFACT: record },
  });
  return { id, label: id, icon: 'Zap', state: s, canvas: {} } as unknown as Surface;
}

/** A window: its own shell, its own connection, its own copy of each surface's state */
function windowNamed(name: string) {
  const shell = fakeShell({ surfaces: [recording(FLOWS, name), recording(THREADS, name)] });
  const app = createShell(shell.options, { ownsLastActiveSurface: false }).start();
  shell.client.connect();
  return { shell, app };
}

let main: ReturnType<typeof windowNamed>;
let popout: ReturnType<typeof windowNamed>;

beforeEach(async () => {
  heard = [];
  main = windowNamed('main');
  popout = windowNamed('popout');
  await settle();
});
afterEach(() => {
  main.app.stop();
  popout.app.stop();
  vi.restoreAllMocks();
});

const heardIn = (window: string, surface: string) =>
  heard.filter((one) => one.window === window && one.surface === surface).map(({ type }) => type);

it('starts each surface once before anything else reaches it, one that comes later with its pack among them', async () => {
  expect([heardIn('main', FLOWS), heardIn('main', THREADS)]).toEqual([['SURFACE_STARTED', 'SURFACE_ACTIVATED'], ['SURFACE_STARTED']]);

  const later = recording('ext/own', 'main');
  main.shell.acceptSurface(later);
  main.app.send({ type: 'PACK_FRONTEND_LOADED', registrationId: 'runtime', packId: 'ext', surfaceIds: [later.id] });
  main.app.send({ type: 'OPEN_SURFACE', surface: later.id, events: [{ type: 'SELECT_ARTIFACT' }] });
  await settle();
  expect(heardIn('main', later.id)).toEqual(['SURFACE_STARTED', 'SURFACE_ACTIVATED', 'SELECT_ARTIFACT']);
});

it('hands on what the backend tells a surface in every window, and what a window sends in that one alone', () => {
  heard = [];
  // A broadcast, which goes out on every window's connection
  for (const { shell } of [main, popout]) shell.client.receive({ to: THREADS, event: { type: 'SELECT_ARTIFACT' } });
  expect(heard.map(({ window }) => window)).toEqual(['main', 'popout']);

  heard = [];
  main.app.send({ type: 'SEND_TO_SURFACE', surface: THREADS, events: [{ type: 'SELECT_ARTIFACT' }] });
  expect(heard).toEqual([{ window: 'main', surface: THREADS, type: 'SELECT_ARTIFACT' }]);
  expect(main.shell.client.tell, 'and nothing left the window').not.toHaveBeenCalled();
});

it('warns of what the backend tells a surface that is not running, with who sent it', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  main.shell.client.receive({ to: 'memo-pack/memoz', event: { type: 'MEMO_ADDED' }, by: 'memo-pack (action:Add Memo)' });
  main.shell.client.receive({ to: 'memo-pack/memoz', event: { type: 'MEMO_ADDED' } });
  expect(warn.mock.calls).toEqual([
    ['[shell] No surface is running at memo-pack/memoz for MEMO_ADDED sent by "memo-pack (action:Add Memo)"'],
    ['[shell] No surface is running at memo-pack/memoz for MEMO_ADDED'],
  ]);
});

it('tells the person of a send made here that reaches no surface, with who sent it', () => {
  const send = { type: 'SEND_TO_SURFACE', surface: 'memo-pack/memoz', events: [{ type: 'ADD_MEMO' }] } as const;
  main.app.send({ ...send, events: [...send.events], by: 'memo-pack' });
  main.app.send({ ...send, events: [...send.events] });
  expect(main.shell.notify.error.mock.calls).toEqual([
    ["Couldn't reach memo-pack/memoz", 'No surface is declared at "memo-pack/memoz". Sent by "memo-pack".'],
    ["Couldn't reach memo-pack/memoz", 'No surface is declared at "memo-pack/memoz".'],
  ]);
});
