// The app shell's state (which surfaces' tabs show, the surface last open) belongs to the host's `application`
// feature, which keeps it in AppState. A window opens on its first surface, and each connection's CLIENT_CONNECTED
// brings the stored state; what the user changes here is sent back to be recorded, so every window agrees.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createShell, surfaceNavigationItems, withHostLast, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell, surface } from './fakes.ts';

const flows = surface('default-setup/flows');
const threads = surface('default-setup/threads');
let shell = fakeShell({ surfaces: [flows, threads], status: 'ready' });
let fake = shell.client;
let app: ShellRuntime;

beforeEach(() => {
  shell = fakeShell({ surfaces: [flows, threads], status: 'ready' });
  fake = shell.client;
  app = createShell(shell.options, { ownsLastActiveSurface: true }).start();
});

afterEach(() => app.stop());

const connect = (shell: { hasOnboarded?: boolean; surfaceVisibility?: Record<string, boolean>; lastActiveSurface?: string }) => {
  fake.connect();
  fake.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {}, ...shell } });
};
const context = () => app.read()!.data;
/** What the shell told the host over this window's connection */
const told = () => fake.tell.mock.calls.filter(([to]) => to === 'host/application').map(([, event]) => event);

it('opens on its first surface, then on the one last open once the host says which', () => {
  expect(context().activeSurfaceId).toBe('default-setup/flows');

  connect({ lastActiveSurface: 'default-setup/threads' });

  expect(context().activeSurfaceId).toBe('default-setup/threads');
});

it('shows the side panel for a surface that has something in it, as wide as it was, and leaves one that shows', () => {
  const width = () => context().panelSizes.inspectionWidth;
  const show = () => app.send({ type: 'SHOW_SIDE_PANEL' });
  app.send({ type: 'RESIZE_PANEL', panel: 'inspection', size: 500 });
  show();
  expect(width()).toBe(500);

  app.send({ type: 'TOGGLE_INSPECTION_PANEL' });
  expect(width()).toBe(0);
  show();
  expect(width()).toBe(500);
});

it('opens a chat that is shut to half of the window, and leaves one that has room', () => {
  const canvas = () => context().panelSizes.canvasHeight;
  const give = (size: number) => app.send({ type: 'RESIZE_PANEL', panel: 'canvas', size });
  give(80);
  app.send({ type: 'SHOW_CHAT' });
  expect(canvas()).toBe(80);

  give(95);
  app.send({ type: 'SHOW_CHAT' });
  expect(canvas()).toBe(50);

  // One that had all of the window leaves both of them room, whatever it was opened from
  give(95);
  app.send({ type: 'MAXIMIZE_CHAT' });
  app.send({ type: 'RESTORE_CHAT' });
  expect(canvas()).toBe(50);
});

it('stays where it is when the surface last open is not one it has', () => {
  connect({ lastActiveSurface: 'memo-pack/memos' });

  expect(context().activeSurfaceId).toBe('default-setup/flows');
});

// An external pack's frontend loads after the window connects, so its surface arrives later
const memos = surface('memo-pack/memos');
const loadMemoPack = (target = app) => {
  shell.acceptSurface(memos);
  target.send({ type: 'PACK_FRONTEND_LOADED', registrationId: 'runtime', packId: 'memo-pack', surfaceIds: [memos.id] });
};

it("opens on the surface last open once its pack's frontend adds it", () => {
  connect({ lastActiveSurface: 'memo-pack/memos' });
  loadMemoPack();

  expect(context().activeSurfaceId).toBe('memo-pack/memos');
});

it('keeps the surface the user opened while that pack was loading', () => {
  connect({ lastActiveSurface: 'memo-pack/memos' });
  app.send({ type: 'SELECT_SURFACE', surface: 'default-setup/threads' });
  loadMemoPack();

  expect(context().activeSurfaceId).toBe('default-setup/threads');
});

it("opens a popout on an external pack's surface once that pack's frontend adds it, without recording it as the app's", () => {
  const popout = createShell(shell.options, {
    initialSurfaceId: 'memo-pack/memos',
    ownsLastActiveSurface: false,
  }).start();

  loadMemoPack(popout);
  popout.send({ type: 'SELECT_SURFACE', surface: 'default-setup/threads' });

  expect(popout.read()!.data.activeSurfaceId).toBe('default-setup/threads');
  // The main window opens on the surface last open there, never on one a popout showed
  expect(told()).not.toContainEqual(expect.objectContaining({ type: 'SET_LAST_ACTIVE_SURFACE' }));
  popout.stop();
});

// The letter that welcomes someone is drawn in the main window, and is closed there
it('opens a popout on its surface for a new person too', () => {
  app.stop();
  app = createShell(shell.options, { initialSurfaceId: threads.id, ownsLastActiveSurface: false }).start();
  connect({ hasOnboarded: false });

  expect(app.read()!.at).toBe('running.connected');
  expect(context().activeSurfaceId).toBe(threads.id);
});

it("shows the tabs the host's state says to", () => {
  connect({ surfaceVisibility: { 'default-setup/threads': false } });

  expect(
    surfaceNavigationItems(shell.options.catalog, shell.options.packs.surfaceBindings(), context().surfaceVisibility)
      .filter((surface) => surface.visible)
      .map((p) => p.id),
  ).toEqual(['default-setup/flows']);
});

it('hides a tab at once, and sends the host the choice to record', () => {
  app.send({ type: 'SET_SURFACE_VISIBILITY', surface: 'default-setup/threads', visible: false });

  expect(
    surfaceNavigationItems(shell.options.catalog, shell.options.packs.surfaceBindings(), context().surfaceVisibility)
      .filter((surface) => surface.visible)
      .map((p) => p.id),
  ).toEqual(['default-setup/flows']);
  expect(told()).toEqual([{ type: 'SET_SURFACE_VISIBILITY', surface: 'default-setup/threads', visible: false }]);
});

it('sends the host the surface opened, to open on next time', () => {
  app.send({ type: 'SELECT_SURFACE', surface: 'default-setup/threads' });

  expect(told()).toEqual([{ type: 'SET_LAST_ACTIVE_SURFACE', surface: 'default-setup/threads' }]);
});

// Which surface is drawn until a pack brings the one to open with is nobody's choice, so opening that one is one
it('sends the host the surface opened, also when it was drawn while the one last open was on its way', () => {
  connect({ lastActiveSurface: 'memo-pack/memos' });
  app.send({ type: 'SELECT_SURFACE', surface: 'default-setup/flows' });
  loadMemoPack();

  expect(context().activeSurfaceId).toBe('default-setup/flows');
  expect(told()).toEqual([{ type: 'SET_LAST_ACTIVE_SURFACE', surface: 'default-setup/flows' }]);
});

// A pack's frontend loads after the window starts, and its surfaces join before the app's own
it("keeps the host's surfaces after every pack's, each group in its order", () => {
  expect(withHostLast([flows.id, 'host/settings', threads.id, 'memo-pack/memos'])).toEqual([
    'default-setup/flows',
    'default-setup/threads',
    'memo-pack/memos',
    'host/settings',
  ]);
});
