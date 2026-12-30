// This window's connection to the backend: one link (`@apackdev/link`) over the port the main process brokers for it,
// and a new one over the port that follows when the backend has started again.
//
// It is one `Port` for as long as the window lives. What is told, asked or followed while there is no connection waits
// for the next, in the order it was made. An ask ends with the connection it was made over, answered `disconnected`; a
// view is followed again over the next. What the backend tells while the window still starts waits for its shell, which
// is only connected once it heard the first of it.
import { dial, join, type Failure, type Link, type Port } from '@apackdev/link';
import type { ShellFailure } from '@apackdev/host/fe';
import { clientEnd } from '@apackdev/host/transport/client-end';
import type { Message } from '@apackdev/sdk/events';
import type { _ApiStatusEvent, _BackendPortTransport, _HostBridge } from '@apackdev/sdk/fe';

export interface TransportSubscriber {
  onConnected(): void;
  /** The connection ended: `onConnected` follows when there is another, and `onFailed` when there will be none */
  onDisconnected(): void;
  onFailed(why: ShellFailure): void;
  /** What a system told a surface */
  onMessage(message: Message): void;
}

export interface WindowTransport extends Port {
  subscribe(subscriber: TransportSubscriber): () => void;
}

type TransportBridge = {
  readonly backendPort?: _HostBridge['backendPort'];
  readonly apiStatus?: Pick<_HostBridge['apiStatus'], 'getStatus' | 'onEvent'>;
};

/** What waits for a connection */
interface Waiting {
  start(backend: Port): void;
  fail(why: Failure): void;
}

/** Why the API process stopped or failed: its message and stack apart, which the error page lays out */
function failureOf(event: Extract<_ApiStatusEvent, { type: 'api:fatal' | 'api:stopped' | 'api:error' }>): ShellFailure {
  if (event.type === 'api:fatal') return { message: `[${event.source ?? 'api'}] ${event.message}`, stack: event.stack };
  const { message, stack } = typeof event.error === 'string' ? { message: event.error } : event.error;
  return { message: message || "apack's backend stopped unexpectedly.", stack };
}

const unavailable = (why: ShellFailure): Failure => ({ kind: 'unavailable', message: typeof why === 'string' ? why : why.message });

export function createWindowTransport(
  getBridge: () => TransportBridge | undefined = () => window.electronAPI as _HostBridge | undefined,
): WindowTransport {
  let connection: { readonly link: Link; readonly backend: Port } | undefined;
  /** Why there will be no connection, until the main process starts the backend again */
  let failure: ShellFailure | undefined;
  let bridged = false;
  const subscribers = new Set<TransportSubscriber>();
  /** What came over this connection before anybody listened, for the first who does */
  const unheard: Message[] = [];
  const waiting = new Set<Waiting>();
  const thrown = (error: unknown) => console.error('[transport]', error);

  function lose(): void {
    if (!connection) return;
    const { link } = connection;
    connection = undefined;
    unheard.length = 0;
    link.close();
    for (const subscriber of subscribers) subscriber.onDisconnected();
  }

  function connect(over: _BackendPortTransport): void {
    lose();
    failure = undefined;
    const link = dial(over, { thrown });
    let ended = false;
    // Ahead of `join`, which tells the asks and views of a link that ended: what one of them does then finds no connection
    link.onEnd(() => {
      ended = true;
      if (connection?.link === link) lose();
    });
    const backend = join(
      link,
      clientEnd((to, event, how) => {
        const message: Message = { to, event: event as Message['event'], ...(how?.cause && { by: how.cause }) };
        if (subscribers.size === 0) unheard.push(message);
        for (const subscriber of subscribers) subscriber.onMessage(message);
      }),
      { thrown },
    );
    if (ended) return;
    connection = { link, backend };
    const starting = [...waiting];
    waiting.clear();
    for (const { start } of starting) {
      try {
        start(backend);
      } catch (error) {
        // An event the link can't carry (an ask or a view is answered so): what told it has gone on, and what waits behind it goes
        thrown(error);
      }
    }
    // Ended by what waited, which was more than a link may hold
    if (connection?.link !== link) return;
    for (const subscriber of subscribers) subscriber.onConnected();
  }

  function giveUp(why: ShellFailure): void {
    lose();
    failure = why;
    const failing = [...waiting];
    waiting.clear();
    for (const { fail } of failing) fail(unavailable(why));
    for (const subscriber of subscribers) subscriber.onFailed(why);
  }

  function bridge(): void {
    const main = bridged ? undefined : getBridge();
    if (!main) return;
    bridged = true;
    main.apiStatus?.onEvent((event) => {
      if (event.type === 'api:started' || event.type === 'api:restarting') failure = undefined;
      else if (event.type !== 'api:stopped' || !event.restarting) giveUp(failureOf(event));
    });
    // The backend may have failed for good before this window started listening
    void main.apiStatus?.getStatus().then(({ error, running, restartAttempts }) => {
      if (!connection && error && !running && restartAttempts >= 3) giveUp(error);
    });
    main.backendPort?.connect(connect);
  }

  /** Runs `start` over the connection there is, else over the next. Answers what takes it back, started or not */
  function connected(start: (backend: Port) => () => void, fail: (why: Failure) => void): () => void {
    bridge();
    if (connection) return start(connection.backend);
    if (failure !== undefined) {
      fail(unavailable(failure));
      return () => {};
    }
    let undo: (() => void) | undefined;
    const wait: Waiting = {
      start: (backend) => {
        undo = start(backend);
      },
      fail,
    };
    waiting.add(wait);
    return () => (undo ? undo() : void waiting.delete(wait));
  }

  // The one subscriber the preload bridge takes: asked for a port as soon as there is a window to give it to
  bridge();

  return {
    subscribe(subscriber) {
      subscribers.add(subscriber);
      bridge();
      const already = connection;
      const why = failure;
      // As it stood before anybody was told, once the caller has what unsubscribes it
      if (already) {
        queueMicrotask(() => {
          if (connection !== already || !subscribers.has(subscriber)) return;
          subscriber.onConnected();
          for (const message of unheard.splice(0)) subscriber.onMessage(message);
        });
      } else if (why !== undefined) queueMicrotask(() => failure === why && subscribers.has(subscriber) && subscriber.onFailed(why));
      return () => {
        subscribers.delete(subscriber);
      };
    },

    tell: (to, event, how) => {
      connected(
        (backend) => {
          backend.tell(to, event, how);
          return () => {};
        },
        () => {},
      );
    },

    ask: (to, name, args, heard, ended, how) =>
      connected(
        (backend) => backend.ask(to, name, args, heard, ended, how),
        (why) => ended({ ok: false, failure: why }),
      ),

    follow(feature, view, args, shown, over, how) {
      let stopped = false;
      let leave: () => void;
      const start = () => {
        leave = connected((backend) => {
          const following = backend.follow(
            feature,
            view,
            args,
            shown,
            (why) => {
              if (why.kind !== 'disconnected') over(why);
              else if (!stopped) start();
            },
            how,
          );
          return () => following.stop();
        }, over);
      };
      start();
      return {
        stop: () => {
          stopped = true;
          leave();
        },
      };
    },
  };
}

export const windowTransport = createWindowTransport();
