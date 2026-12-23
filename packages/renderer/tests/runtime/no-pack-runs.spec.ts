// The window as the app composes it when no pack runs: each was turned off, or stopped as the app started. The app's own
// surfaces are all it has, and it is in Settings, at the page that says of each pack why it doesn't run.
import { hostDeclaration, HOST, type ShellConnection } from '@apackdev/host/fe';
import { expect, it, vi } from 'vitest';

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

it.each([
  ['a new person', false],
  ['a person who has been shown around', true],
])('is in Settings, at the packs, for %s', async (_who, hasOnboarded) => {
  if (!fePacks.getRegisteredSurfaces().length) fePacks.registerPackFE({ kind: 'native', declaration: hostDeclaration }, hostFrontend);
  const shell = createAppShell().start();
  connection.onConnected();
  connection.onMessage({ to: HOST.application, event: { type: 'CLIENT_CONNECTED', hasOnboarded, surfaceVisibility: {} } });

  await vi.waitUntil(() => shell.read()!.data.packFrontendsLoaded);

  expect(shell.read()).toMatchObject({ at: 'running.connected', data: { activeSurfaceId: HOST.settings } });
  expect(shell.readSurface(HOST.settings)).toMatchObject({ data: { page: 'packs' } });
  shell.stop();
});
