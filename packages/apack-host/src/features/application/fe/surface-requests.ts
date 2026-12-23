// Asking for a surface: opening one, sending it events without opening it, and opening whichever takes an entity. A
// request for one whose pack's frontend is still loading waits in `awaitingSurface`, and is refused once loading settles
// without it (`pack-surfaces.ts`).
import type { SurfaceEvent } from '@apackdev/sdk/fe';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { checkEntityOpening } from './entity-opening.ts';
import { packFrontendsPending, type ShellHandlers, type ShellScope } from './shell-scope.ts';
import type { ShellEvent, WaitingRequest } from './types.ts';

/**
 * What waits, once something newer decides what is open: an open still waiting becomes a delivery of its events, or
 * goes when it had none. An entity's open is the entity opening's to cancel.
 */
export const supersedeWaitingOpens = (awaitingSurface: readonly WaitingRequest[]): WaitingRequest[] =>
  awaitingSurface
    .filter((request) => !request.select || request.entityToken || request.events.length > 0)
    .map((request) => (request.select && !request.entityToken ? { ...request, select: false } : request));

/** A request that waited, made again now that its surface is here */
export const askedAgain = ({ surface, events, select, sender, answering, call, entityToken }: WaitingRequest): ShellEvent =>
  select
    ? { type: 'OPEN_SURFACE', surface, events, entityToken }
    : { type: 'SEND_TO_SURFACE', surface, events, ...sender, answering, call };

export const surfaceRequestHandlers = ({ catalog, runtime, entityOpening, currentSurface, unavailable, refuse }: ShellScope) =>
  ({
    OPEN_ENTITY: (event, { tell, child }) => {
      tell(child('entityOpening'), event);
      return { data: { wantsDefaultSurface: false, pendingSurfaceId: null } };
    },

    ENTITY_OPEN_FINISHED: (event, { data }) => ({
      data: { awaitingSurface: data.awaitingSurface.filter((request) => request.entityToken !== event.token) },
    }),

    DELIVER_ENTITY: (event, { tell }) => {
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: event.surface, event: event.event });
    },

    OPEN_SURFACE: (event, { data, raise, tell, read, child }) => {
      const { surface, events, entityToken } = event;
      if (!entityToken) tell(child('entityOpening'), { type: 'CANCEL' });
      const awaitingSurface = supersedeWaitingOpens(data.awaitingSurface);
      const request: WaitingRequest = {
        surface,
        events,
        entityToken,
        select: true,
        sender: {},
      };

      if (entityToken) {
        const opening = checkEntityOpening(read(child('entityOpening')), entityToken, entityOpening);
        if (!opening.current) return { data: { awaitingSurface } };
        if (opening.problem) {
          refuse({ tell, child }, request, opening.problem);
          return { data: { awaitingSurface } };
        }
      }
      const reason = unavailable(surface);
      if (reason) {
        refuse({ tell, child }, request, reason);
        return { data: { awaitingSurface } };
      }
      const accepted = currentSurface(data, surface);
      if (!accepted) {
        if (catalog.status() === 'loading' || packFrontendsPending(data)) {
          return { data: { awaitingSurface: [...awaitingSurface, request] } };
        }
        refuse({ tell, child }, request);
        return { data: { awaitingSurface } };
      }

      if (entityToken) tell(child('entityOpening'), { type: 'READY', token: entityToken });
      // A maximized chat is over the surface that is open too, unless that is the one that has it
      const isHidden = data.panelSizes.chatMaximized && !accepted.chat;
      if (data.activeSurfaceId !== surface || isHidden) raise({ type: 'SELECT_SURFACE_BY_SHELL', surface });
      if (data.defaultToggles.canvas) raise({ type: 'DEFAULT_TOGGLE', area: 'canvas' });
      if (events.length > 0 || entityToken) {
        raise({ type: 'DELIVER_SURFACE_EVENTS', surface, events, entityToken });
      }
      return { data: { awaitingSurface } };
    },

    SEND_TO_SURFACE: (event, { data, raise, tell, child }) => {
      const { surface, events, from, via, asker, answering, call } = event;
      const request: WaitingRequest = {
        surface,
        events,
        select: false,
        sender: { from, via, asker },
        answering,
        call,
      };
      const reason = unavailable(surface);
      if (reason) {
        refuse({ tell, child }, request, reason);
        return;
      }
      if (!currentSurface(data, surface)) {
        if (catalog.status() === 'loading' || packFrontendsPending(data)) {
          return { data: { awaitingSurface: [...data.awaitingSurface, request] } };
        }
        refuse({ tell, child }, request);
        return;
      }
      if (events.length > 0) {
        raise({
          type: 'DELIVER_SURFACE_EVENTS',
          surface,
          events,
          asker,
          answering,
          call,
        });
      }
    },

    OPEN_SURFACE_FROM_APP: (event, { data, raise, tell }) => {
      if (!data.ownsLastActiveSurface) return;
      const { surface, events = [] } = event;
      const deliverable = Array.isArray(events) && events.every((e) => isPlainObject(e) && typeof e.type === 'string');
      if (typeof surface !== 'string' || !deliverable) {
        tell(
          { peer: 'shellNotify' },
          {
            type: 'ERROR',
            title: "Couldn't open a surface",
            detail: `A pack asked the app to open "${String(surface)}" with events it can't deliver`,
          },
        );
        return;
      }
      raise({ type: 'OPEN_SURFACE', surface, events: events as SurfaceEvent[] });
    },

    DELIVER_SURFACE_EVENTS: (event, { data, tell, child }) => {
      const { surface, events, asker, entityToken, answering, call } = event;
      if (entityToken) {
        tell(child('entityOpening'), { type: 'DELIVER', token: entityToken });
        return;
      }
      if (!currentSurface(data, surface) || !runtime.hasSurface(surface)) {
        refuse(
          { tell, child },
          { surface, select: false, sender: { asker }, answering, call },
          `The surface "${surface}" is no longer ready.`,
        );
        return;
      }
      const callInfo = { call, answering };
      for (const e of events) {
        tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: surface, event: e, asker, call: callInfo });
      }
    },
  }) satisfies ShellHandlers;
