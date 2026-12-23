// The API's process: it starts the app, serves it to the app's windows and tools, and stops it however the process ends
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
    app = await startApp();
  } catch (error) {
    writeFatalError(error, 'startApp');
    process.exit(1);
  }

  // Whatever ends the process, a quit, a reload or an error nobody caught: what windows reach first, then the app
  const running = new DisposableStack();
  running.defer(() => void app.stop());
  process.on('exit', () => running.dispose());

  // A quit or a dev reload arrived while the app was starting, so nothing is served
  if (isShutdownRequested()) process.exit(0);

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

  // At once, when it was asked for while the transport started. The process ends itself rather than wait for whatever a
  // pack still has open: Electron main kills one that is still here after its delay
  registerGracefulShutdown(() => process.exit(0));

  console.log(transport.socket ? `✅ API Server ready (tool socket: ${transport.socket})` : '✅ API Server ready');
  notifyServerReady(transport.socket);
})();
