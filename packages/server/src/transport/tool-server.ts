// Who can connect to the API: the app's windows, each over a `MessagePort` Electron main brokers, and, in development
// and tests (or with `APACK_TOOL_SOCKET=1`), the tools of the user running the app, over a socket only that user may
// open. There is no TCP port. Each connection is one link of the link bus's (`link-bus.ts`).
import { randomBytes, randomUUID } from 'node:crypto';
import { port as portTransport, stream, type Accepting, type Transport } from '@apackdev/link';
import {
  removeApiRuntimeFile,
  shouldExposeToolSocket,
  startToolSocketServer,
  writeApiRuntimeFile,
  type ToolSocketServer,
} from '@apackdev/host/transport/tool-socket';
import { resolveAppEnvironment, type AppEnv } from '@apackdev/sdk/env';
import * as fs from 'node:fs';
import { registerWindowGoneHandler, registerWindowPortHandler, type LifecycleBridge } from '../boot/lifecycle.ts';
import { appClaims, appPacks, appViews, backendActor } from '../runtime/index.ts';
import { rootEvents } from './emitter.ts';
import { createLinkBus, type LinkBusDeps } from './link-bus.ts';

/** How long a connection to the tool socket may take to sign in, which is the first thing it says */
const SIGN_IN_MS = 2_000;

export interface HostTransportOptions {
  appDir?: string;
  appEnv?: AppEnv;
  env?: NodeJS.ProcessEnv;
  /** Where the tool socket is made: `toolSocketAddress`'s options */
  tmpDir?: string;
  platform?: NodeJS.Platform;
  lifecycle?: Pick<LifecycleBridge, 'registerWindowPortHandler' | 'registerWindowGoneHandler'>;
  linkBus?: LinkBusDeps;
}

export interface HostTransport extends Disposable {
  /** The tool socket's address, where there is one */
  readonly socket: string | undefined;
  /** Ends every connection and stops taking them, at once. Resolves when the tool socket is closed */
  close(): Promise<void>;
}

/** Starts taking connections, and says where in `<appDir>/api-runtime.json` */
export async function startHostTransport(options: HostTransportOptions = {}): Promise<HostTransport> {
  const environment = options.appDir === undefined || options.appEnv === undefined ? resolveAppEnvironment() : undefined;
  const appDir = options.appDir ?? environment!.appDir;
  const appEnv = options.appEnv ?? environment!.env;
  const deps = options.linkBus ?? {
    packs: () => appPacks,
    bus: () => backendActor,
    views: () => appViews,
    claims: appClaims,
    rootEvents,
  };
  const { registerWindowPortHandler: onWindowPort, registerWindowGoneHandler: onWindowGone } = options.lifecycle ?? {
    registerWindowPortHandler,
    registerWindowGoneHandler,
  };

  const take = (connections: Accepting<string>, transport: Transport, connectionId: string, ended: () => void) => {
    // Neither a port nor a socket is dialled again, so nothing of the connection is kept for whoever had it
    transport.onClose(() => {
      connections.gone(connectionId);
      ended();
    });
    connections.take(transport, connectionId);
  };

  fs.mkdirSync(appDir, { recursive: true });
  const undo = new DisposableStack();
  let toolSocket: ToolSocketServer | undefined;

  if (shouldExposeToolSocket(appEnv, options.env)) {
    const token = randomBytes(32).toString('base64url');
    const signingIn = new Map<string, NodeJS.Timeout>();
    const settle = (connectionId: string) => {
      clearTimeout(signingIn.get(connectionId));
      signingIn.delete(connectionId);
    };
    const tools = createLinkBus(deps, { token, signedIn: settle });
    undo.defer(() => tools.close('ended'));
    toolSocket = await startToolSocketServer({
      appDir,
      token,
      tmpDir: options.tmpDir,
      platform: options.platform,
      onConnection(socket) {
        const connectionId = `tool:${randomUUID()}`;
        signingIn.set(
          connectionId,
          setTimeout(() => tools.gone(connectionId), SIGN_IN_MS),
        );
        take(tools, stream(socket), connectionId, () => settle(connectionId));
      },
    });
  } else {
    writeApiRuntimeFile(appDir, { pid: process.pid });
    undo.defer(() => removeApiRuntimeFile(appDir, { onlyIfPid: process.pid }));
  }

  const windows = createLinkBus(deps);
  undo.defer(() => windows.close('ended'));
  /** The connection each window has now: one it had before it reloaded has ended */
  const connected = new Map<number, string>();
  const drop = (windowId: number) => {
    const connectionId = connected.get(windowId);
    connected.delete(windowId);
    if (connectionId) windows.gone(connectionId);
  };
  undo.defer(
    onWindowPort((port, { windowId, generation }) => {
      drop(windowId);
      const connectionId = `window:${windowId}:${generation}:${randomUUID()}`;
      connected.set(windowId, connectionId);
      take(windows, portTransport(port), connectionId, () => {
        if (connected.get(windowId) === connectionId) connected.delete(windowId);
      });
    }),
  );
  undo.defer(onWindowGone(drop));

  const close = async () => {
    undo.dispose();
    await toolSocket?.close();
  };
  return {
    socket: toolSocket?.address,
    close,
    [Symbol.dispose]: () => void close(),
  };
}
