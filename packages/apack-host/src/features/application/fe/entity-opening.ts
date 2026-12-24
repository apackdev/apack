import { state, type Value } from '@apackdev/state';
import { entityTypeOf, type SurfaceEvent } from '@apackdev/sdk/fe';
import type { EARS } from '@apackdev/sdk';
import type { OpenEntity } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { isEqual } from '../../settings/document.ts';
import {
  selectEntityDestination,
  getEligibleSurface,
  type EntityDestinationSelection,
  type ShellSurfaceCatalog,
} from '../../../fe/surface-selection.ts';
import type { SurfaceFrontendBinding } from '../../../fe/pack-store.ts';
import type { SurfaceCatalogEntry } from '../../../packs/catalog.ts';
import type { ShellClient } from '../../../fe/client.ts';

export const ENTITY_OPENING_ID = 'entity-opening';

/** What a person is told while the window has no connection */
export const NOT_CONNECTED = "apack isn't connected to its backend.";
const NOT_AVAILABLE = 'The view that opens this item is no longer available.';

/** Plain serializable identity for an accepted `SurfaceFrontendBinding` held outside machine `data`. */
export interface SurfaceBindingIdentity {
  readonly token: string;
  readonly packId: string;
  readonly declarationRevision?: string;
  readonly registrationId?: string;
  readonly buildRevision?: string;
}

let nextBindingToken = 0;
const bindingTokens = new WeakMap<SurfaceFrontendBinding, string>();

function bindingIdentityOf(binding: SurfaceFrontendBinding | undefined): SurfaceBindingIdentity | undefined {
  if (!binding) return undefined;
  let token = bindingTokens.get(binding);
  if (!token) {
    token = `surface-binding:${++nextBindingToken}`;
    bindingTokens.set(binding, token);
  }
  return {
    token,
    packId: binding.packId,
    ...(binding.declarationRevision !== undefined && { declarationRevision: binding.declarationRevision }),
    ...(binding.registrationId !== undefined && { registrationId: binding.registrationId }),
    ...(binding.buildRevision !== undefined && { buildRevision: binding.buildRevision }),
  };
}

function matchesBindingIdentity(current: SurfaceFrontendBinding | undefined, captured: SurfaceBindingIdentity): boolean {
  return (
    current !== undefined
    && bindingTokens.get(current) === captured.token
    && current.packId === captured.packId
    && current.declarationRevision === captured.declarationRevision
    && current.registrationId === captured.registrationId
    && current.buildRevision === captured.buildRevision
  );
}

export interface EntityOpenRequest {
  readonly id: EARS.EntityId;
  readonly token: string;
  readonly target?: {
    readonly declaration: SurfaceCatalogEntry;
    readonly binding?: SurfaceBindingIdentity;
  };
}

export type EntityOpeningEvent =
  | OpenEntity
  | { type: 'CANCEL' }
  | { type: 'CHANGED' }
  | { type: 'UNLOADED'; packId: string }
  | { type: 'READY'; token: string }
  | { type: 'DELIVER'; token: string }
  | { type: 'REFUSED'; token: string; detail: string };

export type EntityOpeningReport =
  | { type: 'ENTITY_OPEN_FINISHED'; token: string }
  | { type: 'OPEN_SURFACE'; surface: string; events: SurfaceEvent[]; entityToken: string }
  | { type: 'DELIVER_ENTITY'; surface: string; event: OpenEntity }
  | { type: 'NOTIFY_ERROR'; title: string; detail: string };

export type EntityOpeningShape = {
  data: {
    request: EntityOpenRequest | null;
  };
  reports: EntityOpeningReport;
  states: {
    idle: {};
    catalog: {};
    checking: {};
    waiting: {};
  };
};

export interface EntityOpeningOptions {
  client: ShellClient;
  catalog: ShellSurfaceCatalog;
  bindings(): ReadonlyMap<string, SurfaceFrontendBinding>;
  isConnected(): boolean;
  hasSurface(surfaceRef: string): boolean;
}

function destinationDetail(selection: EntityDestinationSelection): string {
  const labels = (destinations: readonly SurfaceCatalogEntry[]) => destinations.map(({ declaration }) => declaration.label).join(', ');
  switch (selection.status) {
    case 'disabled':
      return `The view that opens this item is turned off: ${labels(selection.destinations)}.`;
    case 'ambiguous':
      return `More than one view opens this kind of item: ${labels(selection.destinations)}.`;
    case 'unclaimed':
      return 'No view opens this kind of item.';
    default:
      return NOT_CONNECTED;
  }
}

export function destinationProblem(
  options: Pick<EntityOpeningOptions, 'catalog' | 'bindings'>,
  request: EntityOpenRequest,
): string | undefined {
  const selection = selectEntityDestination(options.catalog, entityTypeOf(request.id));
  if (selection.status !== 'declared') return destinationDetail(selection);
  if (!request.target) return undefined;
  const { declaration, binding } = request.target;
  if (
    !isEqual(selection.destination, declaration)
    || (binding && !matchesBindingIdentity(options.bindings().get(selection.destination.featureRef), binding))
    // The pack runs anew, and this window hasn't loaded the frontend that goes with it yet
    || (binding?.registrationId !== undefined
      && options.catalog.running().find((pack) => pack.id === binding.packId)?.registrationId !== binding.registrationId)
  ) {
    return 'The pack that opens this item was reloaded. Try again.';
  }
}

/** One owner from intent to delivery; the shell readiness queue carries only its token. */
export function createEntityOpeningState(options: EntityOpeningOptions) {
  const { client, catalog, bindings } = options;
  let requested = 0;
  const refuse = (report: (event: EntityOpeningReport) => void, request: EntityOpenRequest | null, detail: string) => {
    if (request) report({ type: 'NOTIFY_ERROR', title: `Couldn't open ${request.id}`, detail });
  };

  return state<EntityOpeningShape, EntityOpeningEvent>()({
    initial: 'idle',
    data: {
      request: null,
    },
    on: {
      OPEN_ENTITY: (event, { data, report }) => {
        if (data.request) report({ type: 'ENTITY_OPEN_FINISHED', token: data.request.token });
        const request: EntityOpenRequest = { id: event.id, token: `${ENTITY_OPENING_ID}:${++requested}` };
        if (typeof request.id !== 'string' || !request.id.includes('-')) {
          refuse(report, request, "This isn't a valid ID.");
          report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
          return { at: 'idle', data: { request: null } };
        }
        if (!options.isConnected()) {
          refuse(report, request, NOT_CONNECTED);
          report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
          return { at: 'idle', data: { request: null } };
        }
        if (catalog.status() === 'loading') {
          return { at: 'catalog', data: { request } };
        }
        const problem = destinationProblem(options, request);
        if (problem) {
          refuse(report, request, problem);
          report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
          return { at: 'idle', data: { request: null } };
        }
        const selection = selectEntityDestination(catalog, entityTypeOf(request.id));
        if (selection.status !== 'declared') throw new Error('Entity destination was not resolved');
        const declaration = selection.destination;
        const binding = getEligibleSurface(catalog, bindings(), declaration.featureRef)
          ? bindingIdentityOf(bindings().get(declaration.featureRef))
          : undefined;
        return {
          at: 'checking',
          data: { request: { ...request, target: { declaration, binding } } },
        };
      },
      CANCEL: (_event, { data, report }) => {
        if (data.request) report({ type: 'ENTITY_OPEN_FINISHED', token: data.request.token });
        return { at: 'idle', data: { request: null } };
      },
      REFUSED: (event, { data, report }) => {
        if (!data.request || data.request.token !== event.token) return;
        refuse(report, data.request, event.detail);
        report({ type: 'ENTITY_OPEN_FINISHED', token: data.request.token });
        return { at: 'idle', data: { request: null } };
      },
      UNLOADED: (event, { data, report }) => {
        if (data.request?.target?.declaration.packId !== event.packId) return;
        refuse(report, data.request, NOT_AVAILABLE);
        report({ type: 'ENTITY_OPEN_FINISHED', token: data.request.token });
        return { at: 'idle', data: { request: null } };
      },
      CHANGED: (_event, { data, report }) => {
        if (!data.request?.target) return;
        const problem = destinationProblem(options, data.request);
        if (!problem) return;
        refuse(report, data.request, problem);
        report({ type: 'ENTITY_OPEN_FINISHED', token: data.request.token });
        return { at: 'idle', data: { request: null } };
      },
    },
    states: {
      idle: {},
      catalog: {
        on: {
          CHANGED: (_event, { data, report }) => {
            const request = data.request;
            if (!request) return { at: 'idle', data: { request: null } };
            if (!options.isConnected()) {
              refuse(report, request, NOT_CONNECTED);
              report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
              return { at: 'idle', data: { request: null } };
            }
            if (catalog.status() === 'loading') return;
            const problem = destinationProblem(options, request);
            if (problem) {
              refuse(report, request, problem);
              report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
              return { at: 'idle', data: { request: null } };
            }
            const selection = selectEntityDestination(catalog, entityTypeOf(request.id));
            if (selection.status !== 'declared') throw new Error('Entity destination was not resolved');
            const declaration = selection.destination;
            const binding = getEligibleSurface(catalog, bindings(), declaration.featureRef)
              ? bindingIdentityOf(bindings().get(declaration.featureRef))
              : undefined;
            return {
              at: 'checking',
              data: { request: { ...request, target: { declaration, binding } } },
            };
          },
        },
      },
      checking: {
        run: async ({ data, outside, report }) => {
          const request = data.request;
          if (!request) return { at: 'idle', data: { request: null } };
          const exists = await outside((signal) => client.entityExists(request.id, signal));
          if (!exists) {
            refuse(report, request, 'This item no longer exists or is in the trash.');
            report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
            return { at: 'idle', data: { request: null } };
          }
          return { at: 'waiting' };
        },
        failed: (error, { data, report }) => {
          const request = data.request;
          refuse(report, request, errorMessage(error));
          if (request) report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
          return { at: 'idle', data: { request: null } };
        },
      },
      waiting: {
        run: ({ data, report }) => {
          const request = data.request;
          if (!request?.target) return;
          report({
            type: 'OPEN_SURFACE',
            surface: request.target.declaration.featureRef,
            events: [],
            entityToken: request.token,
          });
        },
        on: {
          READY: (event, { data, report }) => {
            const request = data.request;
            if (!request || request.token !== event.token) return;
            const problem = destinationProblem(options, request);
            if (problem) {
              refuse(report, request, problem);
              report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
              return { at: 'idle', data: { request: null } };
            }
            return {
              data: {
                request: {
                  ...request,
                  target: {
                    ...request.target!,
                    binding: request.target!.binding ?? bindingIdentityOf(bindings().get(request.target!.declaration.featureRef)),
                  },
                },
              },
            };
          },
          DELIVER: (event, { data, report }) => {
            const request = data.request;
            if (!request || request.token !== event.token) return;
            const surface = request.target!.declaration.featureRef;
            const problem =
              destinationProblem(options, request)
              ?? (!getEligibleSurface(catalog, bindings(), surface) || !options.hasSurface(surface) ? NOT_AVAILABLE : undefined);
            if (problem) refuse(report, request, problem);
            else report({ type: 'DELIVER_ENTITY', surface, event: { type: 'OPEN_ENTITY', id: request.id } });
            report({ type: 'ENTITY_OPEN_FINISHED', token: request.token });
            return { at: 'idle', data: { request: null } };
          },
        },
      },
    },
  });
}

export type EntityOpeningState = ReturnType<typeof createEntityOpeningState>;

/** Queue admission reads the owner's current request; it never captures another request copy. */
export function checkEntityOpening(
  opening: Value<EntityOpeningShape> | undefined,
  token: string,
  options: Pick<EntityOpeningOptions, 'catalog' | 'bindings'>,
): { current: false } | { current: true; problem?: string } {
  const request = opening?.data.request ?? null;
  return request?.token === token ? { current: true, problem: destinationProblem(options, request) } : { current: false };
}
