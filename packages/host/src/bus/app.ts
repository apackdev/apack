// The app's bus: every registered pack's systems, joined to the app's root events, over which the rest of the backend sends
// and the server delivers.
import type { Clock } from '@apackdev/state';
import { _boundAppEars } from '@apackdev/sdk/ears';
import { _rootEvents } from '@apackdev/sdk/runtime';
import type { HostSurfaceEvents } from '@apackdev/sdk/events';
import { appState } from '../app-state/index.ts';
import type { PackRegistry } from '../packs/registry.ts';
import { getPacksWithClientLoadedFrontends } from '../packs/layout.ts';
import { createBus, type BackendBus } from './bus.ts';
import { surfaceVisibility } from '../features/application/be/system.ts';
import { HOST } from '../refs.ts';

/** Sent to the application surface after each client connection: the app shell's state, which the window opens with */
export type ApplicationConnectedEvent = Extract<HostSurfaceEvents['host/application'], { type: 'CLIENT_CONNECTED' }>;

export interface AppBusOptions {
  /** The clock the systems' waits run on. The app passes its own, which stops counting while the computer sleeps. */
  clock?: Clock;
}

export function createAppBus(registry: PackRegistry, { clock }: AppBusOptions = {}): BackendBus {
  return createBus({
    registry,
    clock,
    transact: (fn) => _boundAppEars().transactOrRead(fn),
    onOutgoing: (message, client) => _rootEvents().emitOutgoing(message, client),
    listen: ({ send, ask }) => {
      const events = _rootEvents();
      const stops = [
        events.onConnected(() => send({ type: 'CLIENT_CONNECTED' })),
        // Sends to surfaces from outside a system go through the bus, which drops them until a client connects
        events.onSurfaceSend((message, client) => send({ type: 'OUTGOING', message, client })),
        events.onSystemSend((message, client) => send({ type: 'INCOMING', message, client })),
        events.onAsk((to, name, args, onProgress, onDone) => ask({ to, name, args, onProgress, onDone })),
      ];
      return () => stops.forEach((stop) => stop());
    },
    // Each client asks for these packs' startup data once it has tried loading their frontends (`clientReady` of `host/packs`)
    clientLoadedPacks: () => getPacksWithClientLoadedFrontends(registry),
    connectedEvents: () => {
      const { hasOnboarded, lastActiveSurface } = appState.get();
      const event: ApplicationConnectedEvent = {
        type: 'CLIENT_CONNECTED',
        hasOnboarded,
        surfaceVisibility: surfaceVisibility(registry),
        ...(lastActiveSurface !== undefined && { lastActiveSurface }),
      };
      return [{ to: HOST.application, event }];
    },
  });
}
