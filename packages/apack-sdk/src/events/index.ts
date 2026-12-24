// How the parts of a running app talk to each other, and what code sends with. Frontend-safe: no Node module and no
// `services`, since a pack's frontend is handed this module by the window it runs in.
//
// THE PROCESSES. Electron's main process starts the others and hands out their ports, and reads no message. The backend is
// one process: it holds the data and runs what every pack has there, its systems (`@apackdev/state` machines), commands and
// views. Each window is a process of its own, with one machine for the app's shell and one for each surface: a surface that
// two windows show runs twice, and the two share nothing. Local tools are processes too: `apack pack dev`, a test that
// drives the app.
//
// THE PORTS. A window has one `MessagePort` to the backend, which the main process makes for it, and makes again when the
// backend has started again. A tool has one local socket, over which it is served nothing until it has said this run's
// token. No TCP port is open. On either there is one link (`@apackdev/link`), and four things travel on a link:
//
//   tell      to a feature's system, from a window    an event. Nothing answers it
//   ask       to a feature, from a window             a name and an object. Progress, then one outcome, come back
//   follow    to a feature's view, from a window      its result now, and again after each commit that changed it
//   tell      to a surface, from the backend          an event, in every window (`broadcast`) or in one (`sendToWindow`)
//
// The host's own features are told, asked and followed in the same way, by the names `host/<feature>`. Backend code tells
// and asks with the same functions. None of that travels on a link.
//
// AN ASK is a call. The bus (`@apackdev/host/bus`) runs the feature's command of that name, or else asks its system, where
// the system's contract declares the ask. Whoever asked, and nobody else, gets an `Outcome`: the answer, a refusal of a kind
// that the command or the contract names, or one of the ends that any ask can have (`AskEnd`): `failed` for a bug, which is
// reported as well, `unavailable` when nothing has that name, `abandoned` when what was answering stopped, `disconnected`
// when the connection did. An answer is the end of its own ask, so there is nothing to match. Whoever stops waiting (an
// aborted `signal`, a machine that left the state, a window that closed) aborts the `signal` of what is answering.
//
// THE ORDER. What goes over one link arrives in the order it was sent, and the bus handles one message at a time: what a
// handler told before it answered arrives before the answer. An answer, like an event, also waits until the views that this
// window follows have shown what was committed before it was sent, so whoever hears "saved" already sees what was saved.
//
// WHO ASKS. A window never says which one it is. The backend names each connection, and what handles a message reads that
// name as it is entered (`currentClient()`, a command's `client`): it is what `sendToWindow` takes. A window that connects
// again has another name, and `onConnectionEnded` says that one is gone.
//
// WHAT NOTHING TAKES. An event for a feature that isn't there, or that doesn't declare it, is reported by its type, where it
// was going and who sent it (`Message.by`), never by what it holds. Nothing logs what an ask holds either, and one that
// holds a secret's value says so where it is asked (`private`), which also keeps it from whoever watches the link.
import { _isBackendHostBound } from '../runtime/backend-port.ts';
import { _isFeHostBound, boundFeHost } from '../runtime/fe-host.ts';
import { _rootEvents } from '../runtime/root-events.ts';
import { getDesignated, hasDesignation } from '../designations/index.ts';
import { afterCommit } from '../ears/index.ts';
import { resolveName, splitRef } from '../ids/refs.ts';
import { _askOver, type AskName, type AskOptions, type SystemAskMap, type UntypedAskOutcome } from './ask.ts';
import type { SurfaceEvents, SystemEventMap, TypedEvents } from './event-maps.ts';

export * from './ask.ts';
export * from './event-maps.ts';
export * from './host-events.ts';
export { eventTypes, type TypeOfEvent } from './event-types.ts';
export { packSends } from './pack-sends.ts';

/** An event on its way: the ref of the system or the surface it is for, and the event exactly as its sender wrote it */
export interface Message {
  to: string;
  event: { type: string; [key: string]: unknown };
  /** Who sent it, for the report of one that nothing takes: a pack, an action of a pack, or what an error came from */
  by?: string;
}

/** Who sent a message, as every report of one says it: ` by "default-setup"`, or nothing for one that doesn't say */
export const senderSuffix = ({ by }: Pick<Message, 'by'>): string => (by ? ` by "${by}"` : '');

/** A system: its ref, or the role it plays (`{ role: 'agents' }`), found when the message is sent */
export type SystemTarget = string | { role: string };

/** The app's shell, which has a machine among those of the surfaces of its window */
const SHELL = 'host/application';

/** The role of the feature that runs the user's flows */
const FLOWS_ROLE = 'flows';
/** What the feature with that role is told when something happened that flows can start on */
export type FlowEventSent = { type: 'FLOW_EVENT'; name: string; payload: object };

/** What binds a set of sends: how a name becomes a ref, and who is sending */
export interface SendBinding {
  resolve?(name: string): string;
  /** `Message.by` of everything sent */
  by?: string;
}

/** The sends, for whoever `by` is. A pack has its own from `#generated/events`, checked against what it may name */
export function createSends({ resolve = (name) => name, by }: SendBinding = {}) {
  const refOf = (to: SystemTarget): string => (typeof to === 'string' ? resolve(to) : getDesignated(to.role));
  const message = (to: string, event: Message['event']): Message => ({ to, event, ...(by && { by }) });
  const tellSystem = (ref: string, event: Message['event']) => {
    if (_isFeHostBound()) boundFeHost().client.tell(ref, event, by ? { cause: by } : undefined);
    else backendEvents().emitSystemSend(message(ref, event));
  };

  return {
    /** To a surface in every window, once one is connected. From the backend */
    broadcast(surface: string, event: Message['event']): void {
      if (!_isBackendHostBound() && _isFeHostBound()) {
        throw new Error(
          `broadcast("${surface}") is the backend's, over the bus to every window. In the renderer, send to this window's surface with sendToSurface from #generated/events`,
        );
      }
      _rootEvents().emitSurfaceSend(message(resolve(surface), event));
    },

    /** To a surface in the one window that `client` names (`currentClient()`). From the backend */
    sendToWindow(client: string, surface: string, event: Message['event']): void {
      // Without one it would reach every window
      if (!client) {
        throw new Error(
          `sendToWindow("${surface}") was given no connection to send to: \`client\` is absent when what is being handled came from another system or from nothing. To reach every window showing that surface, use broadcast.`,
        );
      }
      _rootEvents().emitSurfaceSend(message(resolve(surface), event), client);
    },

    /** To a surface in this window, through the shell, which waits for one whose pack is still loading, or to the shell. From a window */
    sendToSurface(surface: string, event: Message['event']): void {
      if (!_isFeHostBound() && _isBackendHostBound()) {
        throw new Error(
          `sendToSurface("${surface}") is the renderer's, to this window's surface. On the backend, send over the bus with broadcast from #generated/events`,
        );
      }
      const ref = resolve(surface);
      if (!splitRef(ref)) throw new Error(`"${ref}" doesn't name a surface: a surface is named "<packId>/<featureId>"`);
      const { stateSystem } = boundFeHost();
      if (ref === SHELL) stateSystem.send({ ref }, event);
      else stateSystem.send({ ref: SHELL }, { type: 'SEND_TO_SURFACE', surface: ref, events: [event], ...(by && { by }) });
    },

    /** To a feature's system, which answers nothing. From the backend or a window */
    tell(to: SystemTarget, event: Message['event']): void {
      tellSystem(refOf(to), event);
    },

    /** Says that something happened, for the flows that start on it, once the write it is said in is committed */
    emitFlowEvent(name: string, payload: object = {}): void {
      if (!name) throw new Error('What happened needs a name, which is what flows start on');
      afterCommit(() => {
        // An app without flows has nobody to tell
        if (!hasDesignation(FLOWS_ROLE)) return;
        tellSystem(getDesignated(FLOWS_ROLE), { type: 'FLOW_EVENT', name, payload } satisfies FlowEventSent);
      });
    },

    /**
     * Asks a feature for something it does, a command or what its system answers, and resolves with how that ended.
     * It rejects for one reason only, that `signal` aborted. From the backend or a window
     */
    ask(to: SystemTarget, name: AskName, args: object = {}, options?: AskOptions): Promise<UntypedAskOutcome> {
      return _askOver(_isFeHostBound() ? boundFeHost().client : backendEvents(), refOf(to), name, args, options);
    },
  };
}

function backendEvents() {
  if (_isBackendHostBound()) return _rootEvents();
  throw new Error(
    'No host is bound to send events through: call bindHost(runtime) (backend) or bindFeHost(runtime) (frontend) from @apackdev/sdk/runtime first',
  );
}

/** The sends `#generated/events` hands pack `packId`: a bare name is a feature of its own, any other is `<packId>/<featureId>` */
export function defineEvents<P extends SurfaceEvents, S extends SystemEventMap, A extends SystemAskMap = {}>(
  packId: string,
): TypedEvents<P, S, A> {
  return createSends({ resolve: (name) => resolveName(name, packId), by: packId }) as unknown as TypedEvents<P, S, A>;
}

const unbound = createSends();
/** The sends unchecked, by ref: for a name that arrives as data, and for host code, which has no pack to be typed against */
export const untypedBroadcast = unbound.broadcast;
export const untypedSendToWindow = unbound.sendToWindow;
export const untypedTell = unbound.tell;
export const untypedAsk = unbound.ask;
/** @internal `sendToSurface`, unchecked */
export const _sendToLocalSurface = unbound.sendToSurface;

/** The connection that what is being handled came on */
let serving: string | undefined;

/**
 * The connection the message being handled came on, or nothing when no window or tool sent it (a flow, a schedule, another
 * system). Read it as a handler is entered: after an `await`, and in a timer, nothing is being handled.
 */
export const currentClient = (): string | undefined => serving;

/** @internal Runs `handle` as the handling of what came on `client`'s connection */
export function _serveClient<T>(client: string | undefined, handle: () => T): T {
  const before = serving;
  serving = client;
  try {
    return handle();
  } finally {
    serving = before;
  }
}

/** Calls `callback` each time a client connects, and returns what stops that. On the backend */
export function onConnected(callback: () => void): () => void {
  return _rootEvents().onConnected(callback);
}

/**
 * Calls `callback` when a connection has ended, with the name it had, and returns what stops that. On the backend, for a
 * pack that keeps something for each window: subscribe as the pack starts (`lifecycle.onInit`).
 */
export function onConnectionEnded(callback: (client: string) => void): () => void {
  return _rootEvents().onConnectionEnded(callback);
}
