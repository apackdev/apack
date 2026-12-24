// Which of a window's first moments draw no surface, asked of the shell as the app composes it: a page that nobody opened
// must not flash by, and one that somebody did must not wait for the packs.
import { hostDeclaration, HOST, provideHostState, type ShellConnection } from '@apackdev/host/fe';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, type App } from 'vue';

let connection: ShellConnection;
vi.mock('@/transport/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/transport/client')>()),
  feClient: {
    send: () => {},
    subscribe: (next: ShellConnection) => {
      connection = next;
      return () => {};
    },
    watchView: () => () => {},
  },
}));
const { createAppShell } = await import('@/runtime/shell');
const { fePacks } = await import('@/runtime/packs');
const { hostFrontend } = await import('@/views/host-frontend');
const { useSurfaceAwaited } = await import('@/views/layout/useSurfaceAwaited');

let app: App;
let shell: ReturnType<ReturnType<typeof createAppShell>['start']>;
beforeEach(() => {
  if (!fePacks.getRegisteredSurfaces().length) fePacks.registerPackFE({ kind: 'native', declaration: hostDeclaration }, hostFrontend);
  shell = createAppShell().start();
  app = createApp({
    setup() {
      const isAwaited = useSurfaceAwaited();
      return () => h('p', isAwaited.value ? 'nothing yet' : shell.read()!.data.activeSurfaceId);
    },
  });
  provideHostState(app, shell.system);
  app.mount(document.body);
});
afterEach(() => {
  app.unmount();
  shell.stop();
});

const drawn = () => document.body.textContent;
const connected = (lastActiveSurface?: string) =>
  connection.onMessage({
    to: HOST.application,
    event: { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {}, lastActiveSurface },
  });

it("draws nothing until the packs have come, when it is a pack's surface that was open", async () => {
  await expect.poll(drawn).toBe('nothing yet');
  connected('fixture/board');
  await expect.poll(drawn).toBe('nothing yet');

  connection.onConnected();
  // No pack runs here that could bring it
  await expect.poll(drawn).toBe(HOST.settings);
});

it("draws the app's own surface at once, when that was open", async () => {
  connected(HOST.developer);
  await expect.poll(drawn).toBe(HOST.developer);
  expect(shell.read()!.data.packFrontendsLoaded).toBe(false);
});

it('draws the surface a person opens while the packs are on their way', async () => {
  connected('fixture/board');
  shell.send({ type: 'SELECT_SURFACE', surface: HOST.developer });
  await expect.poll(drawn).toBe(HOST.developer);
  expect(shell.read()!.data.packFrontendsLoaded).toBe(false);
});
