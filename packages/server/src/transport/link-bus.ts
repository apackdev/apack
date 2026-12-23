// What each connection to the API is served, a window's or a tool's alike: tells and asks of the systems, views to
// follow, and what the systems tell surfaces. Each is one `@apackdev/link` link under a connection id of its own, which
// is the `client` a system answers.
import { accept, join, type Accepting, type Link, type Port } from '@apackdev/link';
import { HOST, receiveClientEvent, UnknownClientEventError, type BackendBus, type ParticipantClaims } from '@apackdev/host/bus';
import type { PackRegistry } from '@apackdev/host/packs';
import {
  attachMessageOrigin,
  BUS_CLAIM_ASK,
  BUS_LINK_TARGET,
  BUS_SEND_ASK,
  carryMessageOrigin,
  decodeBusEnvelope,
  decodeBusSendPayload,
  encodeBusEnvelope,
  LINK_CLAIM_CONFLICT,
  originSending,
} from '@apackdev/host/transport/link-protocol';
import { behindSignIn } from '@apackdev/host/transport/sign-in';
import type { ViewHost } from '@apackdev/host/views';
import type { Message } from '@apackdev/sdk/events';
import { splitRef } from '@apackdev/sdk/ids';
import { createLogger } from '@apackdev/sdk/logger';
import { errorMessage, isPlainObject } from '@apackdev/sdk/utils/pure';
import type { RootEventEmitter } from './emitter.ts';
import { safeJsonCodec } from './encoder.ts';

const logger = createLogger('app-events');

export type LinkBusPacks = Pick<PackRegistry, 'getEventValidationMap' | 'getSurfaceEventValidationMap' | 'getPackRegistration'>;

export interface LinkBusDeps {
  readonly packs: () => LinkBusPacks;
  readonly bus: () => BackendBus | undefined;
  readonly views: () => ViewHost;
  readonly claims: ParticipantClaims;
  readonly rootEvents: Pick<RootEventEmitter, 'onOutgoing' | 'emitConnected' | 'emitConnectionEnded'>;
}

/**
 * Whether `ref` names something a reply could reach: a registered system, a registered surface,
 * or a name a live connection claimed.
 */
export function isAddressableRef(packs: LinkBusPacks, claims: ParticipantClaims, ref: string): boolean {
  return packs.getEventValidationMap().has(ref) || packs.getSurfaceEventValidationMap().has(ref) || claims.clientFor(ref) !== undefined;
}

/** Takes connections, each under its own id, and serves them the app. With `signIn`, each once it has said the token */
export function createLinkBus(deps: LinkBusDeps, signIn?: { token: string; signedIn(connectionId: string): void }): Accepting<string> {
  const validateAndDispatch = (
    connectionId: string,
    message: Message,
  ): { ok: true } | { ok: false; code: 'BAD_REQUEST' | 'FORBIDDEN' | 'INTERNAL'; message: string } => {
    const packs = deps.packs();
    if (message.sender !== undefined && !isAddressableRef(packs, deps.claims, message.sender)) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: `"${message.sender}" can't be a sender: it names no registered system, no registered surface and no claimed participant. An answer to it would be sent nowhere and dropped.`,
      };
    }
    try {
      const forwarded: Message = { ...message, client: connectionId };
      carryMessageOrigin(message, forwarded);
      receiveClientEvent(packs, forwarded);
      return { ok: true };
    } catch (error) {
      if (error instanceof UnknownClientEventError) {
        return { ok: false, code: 'BAD_REQUEST', message: error.message };
      }
      return { ok: false, code: 'INTERNAL', message: errorMessage(error) };
    }
  };

  const attachLink = (link: Link, connectionId: string): void => {
    const serverPort: Port = {
      tell: (to, payload, how) => {
        const message = decodeBusEnvelope(to, payload);
        if (!message) {
          logger.warn('Dropped malformed link tell frame', { to, connectionId });
          return;
        }
        attachMessageOrigin(message, how?.origin);
        const outcome = validateAndDispatch(connectionId, message);
        if (!outcome.ok) {
          logger.warn(`Refused link tell "${message.event.type}" to "${message.to}": ${outcome.message}`, {
            to: message.to,
            type: message.event.type,
            code: outcome.code,
            connectionId,
          });
        }
      },

      ask: (to, name, args, heard, endedCb, how) => {
        if (to === BUS_LINK_TARGET && name === BUS_SEND_ASK) {
          const message = decodeBusSendPayload(args);
          if (!message) {
            endedCb({ ok: false, failure: { kind: 'BAD_REQUEST', message: 'Invalid bus send payload' } });
            return () => {};
          }
          attachMessageOrigin(message, how?.origin);
          const outcome = validateAndDispatch(connectionId, message);
          if (outcome.ok) {
            endedCb({ ok: true, value: undefined });
          } else {
            endedCb({ ok: false, failure: { kind: outcome.code, message: outcome.message } });
          }
          return () => {};
        }

        if (to === BUS_LINK_TARGET && name === BUS_CLAIM_ASK) {
          const as = isPlainObject(args) && typeof args.as === 'string' ? args.as : '';
          if (!as || !splitRef(as)) {
            endedCb({
              ok: false,
              failure: {
                kind: 'BAD_REQUEST',
                message: `"${as}" doesn't name a participant: a name is "<packId>/<featureId>", as "${HOST.drive}" is`,
              },
            });
            return () => {};
          }
          const outcome = deps.claims.claim(as, connectionId);
          if (!outcome.ok) {
            endedCb({
              ok: false,
              failure: {
                kind: LINK_CLAIM_CONFLICT,
                message: `"${as}" is already claimed by another connection. Close the other drive session, or claim a different name.`,
              },
            });
            return () => {};
          }
          logger.info(`→ Claimed "${as}"`, { as, connectionId });
          endedCb({ ok: true, value: undefined });
          return () => {};
        }

        const backendBus = deps.bus();
        if (!backendBus) {
          endedCb({
            ok: false,
            failure: { kind: 'unavailable', message: `No "${to}" system is running to answer "${name}"` },
          });
          return () => {};
        }

        return backendBus.ask({
          to,
          name,
          args,
          client: connectionId,
          ...(how ? { how } : {}),
          onProgress: (update, outHow) => heard(update, outHow),
          onDone: (outcome, outHow) => endedCb(outcome, outHow),
        });
      },

      follow: (feature, view, args, shown) =>
        deps.views().watch({ ref: feature, view, ...(args !== undefined ? { args } : {}) }, (update) => shown(update)),
    };

    /** From here on it is a client: it hears what surfaces are told, and what is kept for it goes when it ends */
    const open = () => {
      const unsubOutgoing = deps.rootEvents.onOutgoing((message) => {
        if (message.client !== undefined && message.client !== connectionId) return;
        try {
          remotePort.tell(message.to, encodeBusEnvelope(message), originSending(message));
        } catch (error) {
          logger.error('Failed to send outgoing bus message over link', {
            to: message.to,
            type: message.event.type,
            connectionId,
            error,
          });
        }
      });
      let ended = false;
      link.onEnd(() => {
        ended = true;
        unsubOutgoing();
        deps.claims.release(connectionId);
        deps.rootEvents.emitConnectionEnded(connectionId);
      });
      queueMicrotask(() => {
        if (!ended) deps.rootEvents.emitConnected();
      });
    };

    const mine = signIn
      ? behindSignIn(serverPort, signIn.token, () => {
          signIn.signedIn(connectionId);
          open();
        })
      : serverPort;
    const remotePort = join(link, mine, {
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
