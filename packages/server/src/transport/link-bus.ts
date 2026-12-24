// What each connection to the app is served, a window's or a tool's alike: what it tells and asks the features, the views it
// follows, and what the backend tells surfaces. Each is one `@apackdev/link` link under a connection id of its own, which
// is what the backend knows it by (`currentClient()`, `@apackdev/sdk/events`).
import { accept, join, type Accepting, type Link, type Port } from '@apackdev/link';
import { receiveClientEvent, type BackendBus } from '@apackdev/host/bus';
import { refusedTell } from '@apackdev/host/transport/client-end';
import { behindSignIn } from '@apackdev/host/transport/sign-in';
import type { ViewHost } from '@apackdev/host/views';
import type { Message } from '@apackdev/sdk/events';
import { createLogger, reportError } from '@apackdev/sdk/logger';
import type { RootEvents } from '@apackdev/sdk/runtime';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { safeJsonCodec } from './encoder.ts';

const logger = createLogger('app-events');

/** The parts of the running app that connections reach */
export interface LinkBusDeps {
  readonly packs: Parameters<typeof receiveClientEvent>[0];
  readonly bus: Pick<BackendBus, 'ask'>;
  readonly views: Pick<ViewHost, 'watch'>;
  readonly rootEvents: Pick<RootEvents, 'onOutgoing' | 'emitConnected' | 'emitConnectionEnded'>;
}

/** What a link carries of who sent an event, which is as long as the user made an action's name */
const SENDER_LENGTH = 150;

/** Takes connections, each under its own id, and serves them the app. With `signIn`, each once it has said the token */
export function createLinkBus(deps: LinkBusDeps, signIn?: { token: string; signedIn(connectionId: string): void }): Accepting<string> {
  const serve = (connectionId: string): Port => ({
    tell(to, event, how) {
      if (!isPlainObject(event) || typeof event.type !== 'string') {
        logger.warn('Dropped malformed link tell frame', { to, connectionId });
        return;
      }
      try {
        receiveClientEvent(deps.packs, { to, event: event as Message['event'], ...(how?.cause && { by: how.cause }) }, connectionId);
      } catch (error) {
        // Nothing answers a tell, so whoever is at that window is told
        reportError({ source: 'bus', operation: 'tell', title: refusedTell(to, event.type), error, client: connectionId });
      }
    },

    ask(to, name, args, onProgress, onDone) {
      // By its name alone, as an event is by its type: what it is asked with may be anything, a key's value among it
      logger.info(`→ Asked: "${name}"`, { to });
      return deps.bus.ask({ to, name, args, client: connectionId, onProgress, onDone });
    },

    follow: (feature, view, args, shown) =>
      deps.views.watch({ ref: feature, view, ...(args !== undefined ? { args } : {}) }, (update) => shown(update)),
  });

  const attachLink = (link: Link, connectionId: string): void => {
    /** From here on it is a client: it hears what surfaces are told, and what is kept for it goes when it ends */
    const open = () => {
      const stopSending = deps.rootEvents.onOutgoing(({ to, event, by }, client) => {
        if (client !== undefined && client !== connectionId) return;
        try {
          connection.tell(to, event, by ? { cause: by.slice(0, SENDER_LENGTH) } : undefined);
        } catch (error) {
          logger.error('Failed to send outgoing bus message over link', { to, type: event.type, connectionId, error });
        }
      });
      let ended = false;
      link.onEnd(() => {
        ended = true;
        stopSending();
        deps.rootEvents.emitConnectionEnded(connectionId);
      });
      queueMicrotask(() => {
        if (!ended) deps.rootEvents.emitConnected();
      });
    };

    const served = serve(connectionId);
    const mine = signIn
      ? behindSignIn(served, signIn.token, () => {
          signIn.signedIn(connectionId);
          open();
        })
      : served;
    const connection = join(link, mine, {
      onStall: (stall) => {
        logger.warn('Link view hold stalled; evicted stalled view(s)', {
          connectionId,
          views: stall.views,
          heldFrames: stall.held.frames,
          heldBytes: stall.held.size,
          rounds: stall.rounds,
        });
      },
      thrown: (error) => {
        logger.error('Link peer callback failed', { error, connectionId });
      },
    });
    if (!signIn) open();
  };

  return accept<string>(attachLink, {
    codec: safeJsonCodec,
    thrown: (error) => {
      logger.error('Link transport error', { error });
    },
  });
}
