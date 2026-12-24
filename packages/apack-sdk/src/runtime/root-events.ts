import type { Port } from '@apackdev/state';
import type { Message } from '../events/index.ts';
import type { LogEvent } from '../logger/index.ts';
import { _boundBackendHost } from './backend-port.ts';

/**
 * What joins the parts of the backend that don't hold each other: code that sends, the bus, which gives each message to
 * what handles it, and the server, which has the connections. Each `emit` is heard by whoever called its `on`, which
 * returns what stops that. A message's `client` is the one connection it came on, or goes to: none for one that no window
 * or tool sent, and for one that goes to all of them.
 */
export interface RootEvents {
  emitLog(event: LogEvent): void;
  onLog(listener: (event: LogEvent) => void): () => void;
  emitConnected(): void;
  onConnected(listener: () => void): () => void;
  /** A connection ended, whatever ended it. A window that connects again does so under another name */
  emitConnectionEnded(client: string): void;
  onConnectionEnded(listener: (client: string) => void): () => void;
  /** A message for a system, whoever sends it: the bus gives it to the system */
  emitSystemSend(message: Message, client?: string): void;
  onSystemSend(listener: (message: Message, client?: string) => void): () => void;
  /** A message for a surface, from outside a system: the bus passes it on once a client has connected */
  emitSurfaceSend(message: Message, client?: string): void;
  onSurfaceSend(listener: (message: Message, client?: string) => void): () => void;
  /** A message that the windows receive */
  emitOutgoing(message: Message, client?: string): void;
  onOutgoing(listener: (message: Message, client?: string) => void): () => void;
  /** Asks a feature, as the bus answers it: the one that said so last (`onAsk`) */
  ask: Port['ask'];
  onAsk(answer: Port['ask']): () => void;
}

/** The app has one, and a test runtime its own */
export function createRootEvents(): RootEvents {
  const [emitLog, onLog] = heard<[event: LogEvent]>();
  const [emitConnected, onConnected] = heard<[]>();
  const [emitConnectionEnded, onConnectionEnded] = heard<[client: string]>((error) =>
    console.error('[backend] Releasing what a connection held failed', error),
  );
  const [emitSystemSend, onSystemSend] = heard<[message: Message, client?: string]>();
  const [emitSurfaceSend, onSurfaceSend] = heard<[message: Message, client?: string]>();
  const [emitOutgoing, onOutgoing] = heard<[message: Message, client?: string]>();
  const answering: { ask: Port['ask'] }[] = [];
  return {
    emitLog,
    onLog,
    emitConnected,
    onConnected,
    emitConnectionEnded,
    onConnectionEnded,
    emitSystemSend,
    onSystemSend,
    emitSurfaceSend,
    onSurfaceSend,
    emitOutgoing,
    onOutgoing,
    ask(to, name, args, progress, done, how) {
      const bus = answering.at(-1);
      if (bus) return bus.ask(to, name, args, progress, done, how);
      done({ ok: false, failure: { kind: 'unavailable', message: `"${to}" isn't running, so it can't answer "${name}"` } });
      return () => {};
    },
    onAsk(ask) {
      const bus = { ask };
      answering.push(bus);
      return () => {
        const at = answering.indexOf(bus);
        if (at >= 0) answering.splice(at, 1);
      };
    },
  };
}

/**
 * An `emit` and its `on`. What a listener throws reaches whoever emitted, unless `thrown` takes it: then every other
 * listener is still called, for an event that each of them has something of its own to release on.
 */
function heard<Args extends unknown[]>(thrown?: (error: unknown) => void) {
  const listeners = new Set<{ hear: (...args: Args) => void }>();
  const emit = (...args: Args): void => {
    // Those there as it is emitted: a listener may add or remove one
    const hearing = [...listeners];
    for (const { hear } of hearing) {
      try {
        hear(...args);
      } catch (error) {
        if (!thrown) throw error;
        thrown(error);
      }
    }
  };
  const on = (hear: (...args: Args) => void) => {
    const listener = { hear };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return [emit, on] as const;
}

/** @internal The bound app's; throws, naming bindHost, when no app is bound */
export const _rootEvents = (): RootEvents => _boundBackendHost().transport.rootEvents;
