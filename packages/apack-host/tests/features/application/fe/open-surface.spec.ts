// Opening a surface is the shell's command (OPEN_SURFACE), because only the shell knows which pack frontends are still
// loading: a surface asked for while its pack loads opens once it arrives, one no pack provides is refused once
// loading settles, and one whose pack goes away meanwhile is dropped.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import type { Surface, SurfaceLifecycleEvent } from '@apackdev/sdk/fe';
import { createShell, type ShellRuntime } from '../../../../src/fe/index.ts';
import type { ShellEvent } from '../../../../src/features/application/fe/types.ts';
import { fakeShell, settle } from './fakes.ts';

/** What reached each surface, in order, and whether it was open then */
let heard: Array<{ surface: string; type: string; open: boolean }>;
let app: ShellRuntime;
let shell: ReturnType<typeof fakeShell>;

type RecordingEvent =
  | SurfaceLifecycleEvent
  | { type: 'PAGE.OPEN'; page: string }
  | { type: 'MEMO.OPEN'; id: string }
  | { type: 'MEMO.HIGHLIGHT'; memoId: string };

/** A surface whose state records every event it receives, and whether the shell had it open */
function recording(id: string): Surface {
  const record = (event: { type: string }) => {
    heard.push({ surface: id, type: event.type, open: app?.read()?.data.activeSurfaceId === id });
  };
  const s = state<{}, RecordingEvent>()({
    on: {
      SURFACE_STARTED: record,
      SURFACE_ACTIVATED: record,
      SURFACE_DEACTIVATED: record,
      'PAGE.OPEN': record,
      'MEMO.OPEN': record,
      'MEMO.HIGHLIGHT': record,
    },
  });
  return { id, label: id, icon: 'Zap', state: s, canvas: {} } as unknown as Surface;
}

const opened = () => app.read()!.data.activeSurfaceId;
const eventsOf = (surface: string) => heard.filter((h) => h.surface === surface && !h.type.startsWith('SURFACE_'));

beforeEach(() => {
  heard = [];
  shell = fakeShell({ surfaces: [recording('default-setup/flows'), recording('default-setup/settings')] });
  app = createShell(shell.options, { ownsLastActiveSurface: false }).start();
});

afterEach(() => app.stop());

/** The window connects to a backend that runs `packs`, whose frontends it loads */
async function connectLoading(packs: Array<{ id: string; surfaces: Surface[] }>, release?: Promise<void>) {
  for (const { surfaces } of packs) surfaces.forEach(shell.declareSurface);
  shell.run(...packs.map(({ id }) => ({ id })));
  shell.packFrontends.load.mockImplementation(async (pack) => {
    await release;
    return packs.find((p) => p.id === pack.id)?.surfaces ?? null;
  });
  shell.client.connect();
}

it('opens a registered surface and hands it the events, once it is open', async () => {
  await connectLoading([]);
  await settle();

  app.send({
    type: 'OPEN_SURFACE',
    surface: 'default-setup/settings',
    events: [{ type: 'PAGE.OPEN', page: 'default-setup/threads' }],
  });

  expect(opened()).toBe('default-setup/settings');
  expect(eventsOf('default-setup/settings')).toEqual([{ surface: 'default-setup/settings', type: 'PAGE.OPEN', open: true }]);

  // A pack's surface may ask for one with nothing to hand it, as its backend may
  app.send({ type: 'OPEN_SURFACE', surface: 'default-setup/flows' });
  expect(opened()).toBe('default-setup/flows');
});

it('shows the surface that is open from under a maximized chat, unless the chat is its own', () => {
  const isMaximized = () => app.read()!.data.panelSizes.chatMaximized;
  const maximized = (surface: Surface) => {
    app.stop();
    shell = fakeShell({ surfaces: [surface] });
    app = createShell(shell.options).start();
    shell.client.connect();
    app.send({ type: 'MAXIMIZE_CHAT' });
    app.send({ type: 'OPEN_SURFACE', surface: surface.id, events: [] });
    return isMaximized();
  };
  expect(maximized(recording('default-setup/pages'))).toBe(false);
  expect(maximized({ ...recording('default-setup/threads'), chat: {} })).toBe(true);
});

it("waits for a surface whose pack's frontend is still loading, and opens it with the events once it arrives", async () => {
  let loaded!: () => void;
  const release = new Promise<void>((resolve) => {
    loaded = resolve;
  });
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }], release);

  app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'MEMO.OPEN', id: 'm1' }] });
  expect(opened()).toBe('default-setup/flows');
  expect(shell.notify.error).not.toHaveBeenCalled();

  loaded();
  await settle();

  expect(opened()).toBe('memo-pack/memos');
  expect(eventsOf('memo-pack/memos')).toEqual([{ surface: 'memo-pack/memos', type: 'MEMO.OPEN', open: true }]);
  expect(shell.notify.error).not.toHaveBeenCalled();
});

it('refuses a surface no pack provides once the window knows the packs, naming it', async () => {
  app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memoz', events: [] });
  expect(shell.notify.error).not.toHaveBeenCalled();
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }]);
  await settle();

  expect(opened()).toBe('default-setup/flows');
  expect(shell.notify.error).toHaveBeenCalledWith("Couldn't open memo-pack/memoz", 'No installed pack has this view.');
});

it('refuses at once a surface no pack provides when no pack frontend is loading', async () => {
  await connectLoading([]);
  await settle();

  app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [] });

  expect(shell.notify.error).toHaveBeenCalledWith("Couldn't open memo-pack/memos", 'No installed pack has this view.');
});

it('drops a request whose pack is unloaded while it waits', async () => {
  let loaded!: () => void;
  const release = new Promise<void>((resolve) => {
    loaded = resolve;
  });
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }], release);

  app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'MEMO.OPEN', id: 'm1' }] });
  app.send({ type: 'PACK_SURFACES_UNLOADED', packId: 'memo-pack' });
  loaded();
  await settle();

  expect(app.read()!.data.awaitingSurface).toEqual([]);
  expect(opened()).toBe('default-setup/flows');
  expect(eventsOf('memo-pack/memos')).toEqual([]);
  expect(shell.notify.error).not.toHaveBeenCalled();
});

// SEND_TO_SURFACE is the same wait with a different ending: the renderer's `sendToSurface` (`_sendToLocalSurface`)
// routes through here rather than reaching into the surface's actor, so one owner answers "is that surface here yet"
// for both channels. What it must not do is open the surface — a cross-feature command is not a navigation.
it('hands a registered surface its events without opening it', async () => {
  await connectLoading([]);
  await settle();

  app.send({
    type: 'SEND_TO_SURFACE',
    surface: 'default-setup/settings',
    events: [{ type: 'PAGE.OPEN', page: 'default-setup/threads' }],
  });
  await settle();

  expect(opened()).toBe('default-setup/flows');
  expect(eventsOf('default-setup/settings')).toEqual([{ surface: 'default-setup/settings', type: 'PAGE.OPEN', open: false }]);
});

it("waits for a surface whose pack's frontend is still loading, and delivers once it arrives, still without opening it", async () => {
  let loaded!: () => void;
  const release = new Promise<void>((resolve) => {
    loaded = resolve;
  });
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }], release);

  app.send({ type: 'SEND_TO_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'MEMO.HIGHLIGHT', memoId: 'm1' }] });
  expect(eventsOf('memo-pack/memos')).toEqual([]);

  loaded();
  await settle();

  expect(eventsOf('memo-pack/memos')).toEqual([{ surface: 'memo-pack/memos', type: 'MEMO.HIGHLIGHT', open: false }]);
  expect(opened()).toBe('default-setup/flows');
  expect(shell.notify.error).not.toHaveBeenCalled();
});

/**
 * Refusing at once and refusing after a wait are two branches of the same answer, so they say the same thing.
 * One renderer makes divergence impossible; this is what fails if a second is ever written.
 */
it('says exactly the same thing whether it refuses at once or after waiting', async () => {
  const send: ShellEvent = {
    type: 'SEND_TO_SURFACE',
    surface: 'memo-pack/memoz',
    events: [{ type: 'X' }],
    by: 'other-pack',
  };

  app.send({ ...send });
  expect(shell.notify.error).not.toHaveBeenCalled();
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }]);
  await settle();
  const afterWaiting = (shell.notify.error as ReturnType<typeof vi.fn>).mock.calls.at(-1);

  // The packs are known, so the same send is now refused on the other branch
  app.send({ ...send });
  await settle();
  const atOnce = (shell.notify.error as ReturnType<typeof vi.fn>).mock.calls.at(-1);

  expect(atOnce).toEqual(afterWaiting);
});

// Waiting is where naming the sender helps most: by the time it is refused, what sent it is long done
it('reports a send to a surface no pack provides once the window knows the packs, naming who sent it', async () => {
  app.send({ type: 'SEND_TO_SURFACE', surface: 'memo-pack/memoz', events: [{ type: 'X' }], by: 'other-pack' });
  await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos')] }]);
  await settle();

  expect(shell.notify.error).toHaveBeenCalledWith(
    "Couldn't reach memo-pack/memoz",
    'No installed pack has this view. Requested by "other-pack".',
  );
});

// A pack's system or action asks the app to open a surface with broadcast('host/application', …); every window
// hears it, and only a main window acts: a popout shows its own surface
describe('a request from the app to open a surface', () => {
  it('opens the surface in a main window, with the events', async () => {
    // The fake client holds one window's subscription: this test's window is a main one
    app.stop();
    app = createShell(shell.options, { ownsLastActiveSurface: true }).start();
    shell.client.connect();
    shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {} } });
    await settle();

    shell.client.receive({
      to: 'host/application',
      event: {
        type: 'OPEN_SURFACE',
        surface: 'default-setup/settings',
        events: [{ type: 'PAGE.OPEN', page: 'default-setup/threads' }],
      },
    });
    await settle();

    expect(opened()).toBe('default-setup/settings');
    expect(eventsOf('default-setup/settings')).toEqual([{ surface: 'default-setup/settings', type: 'PAGE.OPEN', open: true }]);
  });

  // A pack builds the payload at runtime (an action, a flow), where its types don't reach: events that aren't
  // deliverable would crash the surface's actor, or the shell's
  it.each([
    ['events that are not an array', 'two'],
    ['an event that is not an object', [null]],
    ['an event without a type', [{ id: 'm1' }]],
  ])('refuses %s, and opens nothing', async (_, events) => {
    app.stop();
    app = createShell(shell.options, { ownsLastActiveSurface: true }).start();
    shell.client.connect();
    shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {} } });
    await settle();

    shell.client.receive({ to: 'host/application', event: { type: 'OPEN_SURFACE', surface: 'default-setup/settings', events } });
    await settle();

    expect(opened()).toBe('default-setup/flows');
    expect(eventsOf('default-setup/settings')).toEqual([]);
    expect(shell.notify.error).toHaveBeenCalledWith("Couldn't open a view", expect.stringContaining('default-setup/settings'));
    expect(app.read()).toBeDefined();
  });

  it('leaves a popout on the surface it shows', async () => {
    await connectLoading([]);
    await settle();

    shell.client.receive({
      to: 'host/application',
      event: {
        type: 'OPEN_SURFACE',
        surface: 'default-setup/settings',
        events: [{ type: 'PAGE.OPEN', page: 'default-setup/threads' }],
      },
    });
    await settle();

    expect(opened()).toBe('default-setup/flows');
    expect(eventsOf('default-setup/settings')).toEqual([]);
  });
});

describe('a later navigation supersedes an open still waiting for its pack', () => {
  async function waiting() {
    let loaded!: () => void;
    const release = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    await connectLoading([{ id: 'memo-pack', surfaces: [recording('memo-pack/memos'), recording('memo-pack/drafts')] }], release);
    return loaded;
  }

  it('stays where the user went, and still delivers the waiting open its events', async () => {
    const loaded = await waiting();
    app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'MEMO.OPEN', id: 'm1' }] });
    app.send({ type: 'SELECT_SURFACE', surface: 'default-setup/settings' });

    loaded();
    await settle();

    expect(opened()).toBe('default-setup/settings');
    expect(eventsOf('memo-pack/memos')).toEqual([{ surface: 'memo-pack/memos', type: 'MEMO.OPEN', open: false }]);
  });

  it('opens only the last of several waiting opens', async () => {
    const loaded = await waiting();
    app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [] });
    app.send({ type: 'OPEN_SURFACE', surface: 'memo-pack/drafts', events: [] });
    const before = heard.length;

    loaded();
    await settle();

    expect(opened()).toBe('memo-pack/drafts');
    expect(
      heard
        .slice(before)
        .filter((h) => h.type === 'SURFACE_ACTIVATED')
        .map((h) => h.surface),
    ).toEqual(['memo-pack/drafts']);
  });
});
