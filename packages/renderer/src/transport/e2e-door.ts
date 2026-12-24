// The E2E suite's door to the backend's features, `window.__e2eSystems`: what `@apackdev/tools/testing`'s `app.send` and
// `app.ask` call, and nothing else does.
import { tellAndWait } from '@apackdev/host/transport/client-end';
import { _askOver, type Message, type UntypedAskOutcome } from '@apackdev/sdk/events';
import { windowTransport } from '@/transport';

type SystemEvent = Message['event'];

export interface E2eSystems {
  /** Tells a backend system an event, resolving once it was handled and rejecting with why no system takes it */
  send(to: string, event: SystemEvent): Promise<void>;
  /** Asks a backend feature, resolving with how it ended */
  ask(to: string, name: string, args: object): Promise<UntypedAskOutcome>;
}

const connection = {
  port: windowTransport,
  hear: (listener: (event: SystemEvent) => void) =>
    windowTransport.subscribe({
      onConnected() {},
      onDisconnected() {},
      onFailed() {},
      onMessage: ({ event }) => listener(event),
    }),
};

export const e2eSystems: E2eSystems = {
  send: (to, event) => tellAndWait(connection, to, event),
  ask: (to, name, args) => _askOver(windowTransport, to, name, args),
};
