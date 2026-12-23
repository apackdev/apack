// The API's process: it starts the app, serves it to the app's windows and tools, and stops it however the process ends
import { createRequire } from 'node:module';
import { assertSourceResolution } from '@apackdev/host/build/source-resolution';
import { loadEnvFile } from './boot/env.ts';
import { installFatalErrorHandling, writeFatalError } from './boot/errors.ts';
import { installShutdownBridge, isShutdownRequested, notifyServerReady, registerGracefulShutdown } from './boot/lifecycle.ts';
import { appClaims, startApp, type App } from './runtime/index.ts';
import { rootEvents } from './transport/emitter.ts';
import { startHostTransport, type HostTransport } from './transport/tool-server.ts';

installFatalErrorHandling();
installShutdownBridge();
loadEnvFile();

(async () => {
  let app: App;
  try {
    // From a checkout packs must get the source of the @apackdev packages, not a stale dist. Electron main starts this process
    // with the condition for it, and whoever starts it by hand with Node has to pass it
    if (!process.versions.electron) assertSourceResolution(createRequire(import.meta.url).resolve, 'The API server');
    app = await startApp();
  } catch (error) {
    writeFatalError(error, 'startApp');
    process.exit(1);
  }

  // However the process ends, by an error nobody caught too: what windows reach stops first, then the app. A quit has
  // stopped both by then
  const running = new DisposableStack();
  running.defer(() => app.stopNow());
  process.on('exit', () => running.dispose());

  // A quit or a dev reload arrived while the app was starting, so nothing is served
  if (isShutdownRequested()) {
    await app.stop();
    process.exit(0);
  }

  let transport: HostTransport;
  try {
    // `api-runtime.json`, the windows' ports, and the local tool socket where there is one
    transport = await startHostTransport({
      linkBus: { packs: () => app.packs, bus: () => app.bus, views: () => app.views, claims: appClaims, rootEvents },
    });
  } catch (error) {
    writeFatalError(error, 'startHostTransport');
    process.exit(1);
  }
  running.use(transport);

  // A quit or a dev reload, at once when it was asked for while the transport started. The process ends itself once the app
  // has stopped, rather than wait for whatever a pack still has open: Electron main kills one still here after its delay
  registerGracefulShutdown(async () => {
    transport.close().catch((error: unknown) => console.error('Closing the connections failed:', error));
    await app.stop();
    process.exit(0);
  });

  console.log(transport.socket ? `✅ API Server ready (tool socket: ${transport.socket})` : '✅ API Server ready');
  notifyServerReady(transport.socket);
})();
