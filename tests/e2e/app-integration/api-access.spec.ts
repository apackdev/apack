// The API opens no TCP port and exposes neither port nor token to renderer windows: windows talk to the backend
// over brokered Electron MessagePorts, and local tools say a token, found through `apack/api-runtime.json`, on the
// user-private local tool socket. A tool with a wrong token, or one that speaks something else, is refused without
// taking the API down.
import * as net from 'node:net';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { connectToolClient } from '@apackdev/host/transport/tool-client';
import { readApiRuntimeFile } from '@apackdev/host/transport/tool-socket';
import { test, expect } from '@apackdev/tools/testing';

/** Sends the local tool socket a line that is no frame, and waits for it to close */
function sendSomethingElse(socketPath: string): Promise<void> {
  return new Promise((resolve) => {
    const socket = net.connect(socketPath, () => {
      socket.write('not a frame\n');
    });
    socket.on('data', () => socket.destroy());
    socket.on('close', () => resolve());
    socket.on('error', () => resolve());
  });
}

test('exposes no TCP port/token to the renderer and enforces token auth on the local tool socket', async ({ appPage, electronApp }) => {
  const bridgeCheck = await appPage.evaluate(() => {
    const api = (window as { electronAPI?: Record<string, unknown> }).electronAPI;
    return {
      hasBackendPort: typeof (api?.backendPort as { connect?: unknown } | undefined)?.connect === 'function',
      hasApiPort: api !== undefined && 'apiPort' in api,
      hasApiToken: api !== undefined && 'apiToken' in api,
    };
  });
  expect(bridgeCheck).toEqual({ hasBackendPort: true, hasApiPort: false, hasApiToken: false });

  const userDataDir = await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR);
  expect(userDataDir, 'the app knows its data dir').toBeTruthy();
  const { appDir } = resolveAppEnvironment({ env: 'test', userDataDir });
  const runtime = readApiRuntimeFile(appDir);
  expect(runtime?.socket, 'the test API publishes a local tool socket').toBeTruthy();
  expect(runtime?.token, 'the test API publishes a local tool token').toBeTruthy();

  for (const token of ['', 'wrong-guess'])
    await expect(connectToolClient({ socket: runtime!.socket!, token })).rejects.toMatchObject({ kind: 'forbidden' });
  await sendSomethingElse(runtime!.socket!);

  // With the run's token a tool is served what a window is
  await using client = await connectToolClient({ appDir });
  await expect(client.ask('host/application', 'entityExists', { id: 'Note-none' })).resolves.toBe(false);
  await expect(client.ask('host/packs', 'devReload', { packId: 'no-such-pack' })).rejects.toThrow('no-such-pack');
});
