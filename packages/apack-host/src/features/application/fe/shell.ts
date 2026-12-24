// The app shell running: one per-window `@apackdev/state` `System` with the shell's state (`machine.ts`) and every host and
// pack surface in it, and what connects that system to the window's connection, the window itself and the pack frontends.
// Its I/O arrives as options (`types.ts`): the renderer composes it with the window's, a test with fakes.
import {
  system,
  windowFrame,
  type Asks,
  type Clock,
  type Handle,
  type Shape,
  type State,
  type System,
  type Value,
  type ViewHost,
} from '@apackdev/state';
import { hostClock, isState, type Surface, type SurfaceEvent } from '@apackdev/sdk/fe';
import { senderSuffix } from '@apackdev/sdk/events';
import type { AppSettings } from '@apackdev/sdk/types';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { reportError } from '@apackdev/sdk/logger';
import { _isFeHostBound } from '@apackdev/sdk/runtime';
import { getEligibleSurface, selectDefaultSurfaceDeclaration } from '../../../fe/surface-selection.ts';
import { HOST } from '../../../refs.ts';
import type { HostNet } from '../../../state.ts';
import { attentionOutside } from './attention.ts';
import { wallClock } from './clock.ts';
import type { EntityOpeningShape, EntityOpeningState } from './entity-opening.ts';
import { pageShortcuts } from './keys.ts';
import { initialPanelSizes } from './layout.ts';
import { createShellState } from './machine.ts';
import { announcePackClientReady, type PackFrontendLoaderState } from './pack-frontends.ts';
import { offered } from './palette/handlers.ts';
import type { ShellRuntimeBridge, ShellShape } from './shell-scope.ts';
import { firstShown, withHostLast } from './surfaces.ts';
import type { ShellEvent, ShellOptions, ShellParams } from './types.ts';

function resolveWindowClock(override?: Clock): Clock {
  return override ?? (_isFeHostBound() ? hostClock() : undefined) ?? wallClock;
}

export interface ShellRuntime {
  /** The per-window `@apackdev/state` frontend system running `host/application` and every active surface. */
  readonly system: System;
  /** Starts the shell state, initial surfaces, and window/connection/catalog listeners. Returns `this`. */
  start(): this;
  /** Stops the shell, all running surfaces, and all listeners cleanly. Idempotent. */
  stop(): void;
  /** Sends an event to the `host/application` shell state. */
  send(event: ShellEvent): void;
  /** Reads the current `host/application` state snapshot directly from `system`. */
  read(): Value<ShellShape> | undefined;
  /** Resolves a registered surface object by ref from the frontend pack registry. */
  surface(ref: string): Surface | undefined;
  /** Resolves the shell's ordered surfaces from the frontend pack registry. */
  surfaces(): readonly Surface[];
  /** Reads a running surface's current `@apackdev/state` snapshot by ref. */
  readSurface<D = Record<string, unknown>>(ref: string): { readonly at?: string; readonly data: D } | undefined;
  /** Sends an event directly to a running surface by ref. */
  sendToSurface(ref: string, event: SurfaceEvent): void;
  /** Reads the entity-opening child state (for tests). */
  entityOpening(): Value<EntityOpeningShape> | undefined;
  /** Observes events delivered to the shell and its running surfaces (for E2E and drive). */
  onEvent(listener: (record: { to: string; event: SurfaceEvent }) => void): { unsubscribe(): void };
}

type ShellHandle = Handle<Value<ShellShape>, ShellEvent, Asks, { entityOpening: EntityOpeningState; packLoader: PackFrontendLoaderState }>;

/** Tells what `read` answers, now and, each time the function it returns is called, when that has become something else */
function telling<T>(read: () => T | undefined, tell: (now: T) => void): () => void {
  let told: T | undefined;
  const look = () => {
    const now = read();
    if (now === undefined || isEqual(now, told)) return;
    told = now;
    tell(now);
  };
  look();
  return look;
}

/**
 * Creates a per-window frontend app shell backed by one `@apackdev/state` `System` (`side: 'window'`) running both
 * the `host/application` shell state and every host and pack surface directly. Call `.start()` after binding the
 * frontend host (`bindFeHost` / `startFeTestRuntime`).
 */
export function createShell(options: ShellOptions, params: ShellParams = {}): ShellRuntime {
  const { packs, catalog, client, settings, packFrontends, storage, notify, pageKeys, attention } = options;
  const { ownsLastActiveSurface = true } = params;

  const cleanups: Array<() => void> = [];
  let started = false;
  let stopped = false;
  let shellHandle: ShellHandle | undefined;

  const observers = new Set<(record: { to: string; event: SurfaceEvent }) => void>();
  const observed = (to: string, event: SurfaceEvent): void => {
    for (const hear of observers) {
      try {
        hear({ to, event });
      } catch {
        // What a test does with an event is its own
      }
    }
  };

  const hasBrowserWindow = typeof globalThis.requestAnimationFrame === 'function' && typeof globalThis.document !== 'undefined';

  const frame = hasBrowserWindow
    ? windowFrame({
        hidden: () => globalThis.document.hidden,
        frame: (run) => {
          globalThis.requestAnimationFrame(run);
        },
        later: (run) => {
          setTimeout(run, 0);
        },
        onHidden: (listener) => {
          const onVisibilityChange = () => {
            if (globalThis.document.hidden) listener();
          };
          globalThis.document.addEventListener('visibilitychange', onVisibilityChange);
          cleanups.push(() => globalThis.document.removeEventListener('visibilitychange', onVisibilityChange));
        },
      })
    : undefined;

  const views: ViewHost = (feature, view, args, updated) =>
    client.watchView({ ref: feature, view, args }, (update) => {
      if (update.ok) updated({ ok: true, value: update.value });
      else updated({ ok: false, failure: { kind: 'failed', message: update.error } });
    });

  const sys = system<HostNet>({
    side: 'window',
    name: 'frontend',
    views,
    clock: resolveWindowClock(options.clock),
    ...(frame ? { frame } : {}),
    onDefect: (defect) => {
      options.onDefect?.(defect);
      reportError({
        source: defect.ref ?? 'frontend',
        operation: 'state',
        severity: 'diagnostic',
        error: defect.error ?? new Error(defect.message),
      });
    },
  });

  // What a component sends its surface is observed as what reaches it from elsewhere is
  const sendFromOutside = sys.send.bind(sys);
  sys.send = (to, event) => {
    if (stopped) return;
    if (sys.read(to)) observed(to.ref, event as SurfaceEvent);
    sendFromOutside(to, event);
  };

  const isRunning = (ref: string): boolean => !stopped && sys.read({ ref }) !== undefined;
  /** Hands a surface an event: now, or once the step whose sends are going out is over */
  const handOver = (ref: string, event: SurfaceEvent): void => {
    observed(ref, event);
    sys.port.tell(ref, event);
  };
  const deliver = (ref: string, event: SurfaceEvent): void => {
    if (isRunning(ref)) handOver(ref, event);
  };
  const stopSurfaces = (refs: readonly string[]): void => {
    for (const ref of refs) if (sys.read({ ref })) sys.stop({ ref });
  };

  const resolveSurface = (ref: string): Surface | undefined =>
    packs.surfaceBindings().get(ref)?.binding ?? packs.getRegisteredSurfaces().find((surface) => surface.id === ref);
  /** Starts the surfaces at `refs`, all of them there before any starts. That it started is the first thing each hears */
  const startSurfaces = (refs: readonly string[]): void => {
    const surfaces = refs.map((ref) => {
      const surface = resolveSurface(ref);
      if (!surface) throw new Error(`Surface "${ref}" is not registered in the frontend pack registry`);
      if (!isState(surface.state)) throw new Error(`Surface "${surface.id}" must be an @apackdev/state State definition`);
      return { ref: surface.id, state: surface.state as State<Shape, SurfaceEvent, Asks> };
    });
    for (const { ref, state } of surfaces) {
      sys.start(ref, state);
      handOver(ref, { type: 'SURFACE_STARTED', ownsAppLayout: ownsLastActiveSurface });
    }
  };

  /** What the shell tells itself as it starts and stops surfaces, which nobody observes */
  const sendToSelf = (event: ShellEvent): void => {
    if (shellHandle && !stopped) sendFromOutside(shellHandle, event);
  };

  cleanups.push(
    // What the surfaces tell and ask goes over this window's connection. What they follow does through `views`
    sys.attach({ tell: client.tell, ask: client.ask, follow: () => ({ stop: () => {} }) }),

    sys.peer('shellNotify', (event) => {
      if (event.type === 'ERROR_PAGE') {
        notify.errorPage(event.title, event.detail);
        return;
      }
      if (event.warn) console.warn(...event.warn);
      notify.error(event.title, event.detail);
    }),
    sys.peer('shellHost', (event) => {
      if (event.type === 'ANNOUNCE_PACK_READY') announcePackClientReady(client, event.packId, event.registrationId);
      else packFrontends.unload(event.packId);
    }),
    sys.peer('shellDeliver', ({ ref, event }) => deliver(ref, event)),
    sys.peer('shellLifecycle', (event) => {
      const { packId } = event;
      if (event.type === 'STOP_FOR_RELOAD') {
        const { registrationId, surfaceIds } = event;
        stopSurfaces(event.stopIds);
        sendToSelf({ type: '_START_PACK_SURFACES', packId, registrationId, surfaceIds });
      } else if (event.type === 'START_PACK_SURFACES') {
        // They handle that they started before the shell takes them in, and so before the backend hears that the pack is
        // ready and tells them what it holds
        startSurfaces(event.surfaceIds);
        sendToSelf({ type: '_COMMIT_PACK_FRONTEND', packId, registrationId: event.registrationId, surfaceIds: event.packSurfaceIds });
      } else {
        stopSurfaces(event.surfaceIds);
        sendToSelf({ type: '_FINISH_PACK_UNLOAD', packId, ...(event.activateId ? { activateId: event.activateId } : {}) });
      }
    }),
  );

  const readShell = () => (shellHandle && !stopped ? sys.read(shellHandle) : undefined);

  const bridge: ShellRuntimeBridge = {
    data: () => readShell()?.data,
    isConnected: () => readShell()?.data.busSubscribed ?? false,
    hasSurface: isRunning,
    surfaceData: (ref) => (stopped ? undefined : (sys.read({ ref }) as { data: Record<string, unknown> } | undefined)?.data),
  };

  const shellState = createShellState(options, bridge);

  const selectedDefaultSurfaceId = (surfaceIds: readonly string[]): string | undefined => {
    const declaration = selectDefaultSurfaceDeclaration(catalog);
    const accepted = declaration ? getEligibleSurface(catalog, packs.surfaceBindings(), declaration.featureRef) : undefined;
    return accepted && surfaceIds.includes(accepted.id) ? accepted.id : undefined;
  };

  const runtime: ShellRuntime = {
    system: sys as unknown as System,

    start() {
      if (started || stopped) return runtime;
      started = true;

      const initialSurfaces = packs.getRegisteredSurfaces();
      const surfaceIds = withHostLast(initialSurfaces.map((surface) => surface.id));
      const initialSurfaceId =
        params.initialSurfaceId && surfaceIds.includes(params.initialSurfaceId) ? params.initialSurfaceId : undefined;
      const claimedDefaultId = selectedDefaultSurfaceId(surfaceIds) ?? null;
      const initialActiveSurfaceId = initialSurfaceId ?? claimedDefaultId ?? firstShown(options, surfaceIds, {})!;
      const surfaceGenerations = Object.fromEntries(surfaceIds.map((id) => [id, 1]));

      shellHandle = sys.start(HOST.application, shellState, {
        surfaceIds,
        activeSurfaceId: initialActiveSurfaceId,
        defaultSurfaceId: claimedDefaultId,
        wantsDefaultSurface: claimedDefaultId === null && params.initialSurfaceId === undefined,
        surfaceHistory: [initialActiveSurfaceId],
        surfaceGenerations,
        panelSizes: initialPanelSizes(storage),
        ownsLastActiveSurface,
        pendingSurfaceId: initialSurfaceId ? null : (params.initialSurfaceId ?? null),
        ...offered(options),
      });

      startSurfaces(surfaceIds);
      deliver(initialActiveSurfaceId, { type: 'SURFACE_ACTIVATED' });

      cleanups.push(
        settings.port.subscribe(
          telling(
            () => settings.port.get<AppSettings>({ kind: 'app' })?.shortcuts,
            () => runtime.send({ type: 'SHORTCUTS_CHANGED' }),
          ),
        ),
      );

      if (pageKeys) {
        const tellShortcuts = telling(() => {
          const now = readShell();
          return now && pageShortcuts(now.data, bridge.surfaceData);
        }, pageKeys.setShortcuts);
        cleanups.push(
          sys.subscribe((changed) => {
            const isAsked = (ref: string) => readShell()?.data.windowCommands.some(({ when, surface }) => when && surface === ref);
            if (changed.some((ref) => ref === HOST.application || isAsked(ref))) tellShortcuts();
          }),
        );
      }

      if (attention) {
        const tellAttention = telling(
          () => {
            const wants = settings.port.get<AppSettings>({ kind: 'app' })?.attention;
            const now = readShell();
            return wants && now && attentionOutside(now.data.attention, wants);
          },
          (outside) => attention.set(...outside),
        );
        cleanups.push(
          sys.subscribe((changed) => {
            if (changed.includes(HOST.application)) tellAttention();
          }),
          settings.port.subscribe(tellAttention),
          attention.onOpen((key) => runtime.send({ type: 'OPEN_ATTENTION', key })),
        );
      }

      cleanups.push(
        // Each window tells its own surfaces of their settings: the ones it follows are the ones they read
        settings.onFeatureChanged((ref, value) => deliver(ref, { type: 'FEATURE_SETTINGS_UPDATED', settings: value })),

        client.subscribe({
          onConnected: () => runtime.send({ type: 'BUS_SUBSCRIBED' }),
          onDisconnected: () => runtime.send({ type: 'BUS_CONNECTION_LOST' }),
          onFailed: (error) => runtime.send({ type: 'BACKEND_ERROR', error }),
          onMessage: (message) => {
            const { to, event } = message;
            if (to === HOST.application) {
              // Every window hears it; the shell tells a backend's request to open a surface from its own window's
              runtime.send((event.type === 'OPEN_SURFACE' ? { ...event, type: 'OPEN_SURFACE_FROM_APP' } : event) as ShellEvent);
            } else if (isRunning(to)) {
              deliver(to, event);
            } else {
              const suffix = senderSuffix(message);
              console.warn(`[shell] No surface is running at ${to} for ${event.type}${suffix && ` sent${suffix}`}`);
            }
          },
        }),
      );

      return runtime;
    },

    stop() {
      if (stopped) return;
      stopped = true;
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
      sys.stop();
    },

    send(event) {
      if (shellHandle) sys.send(shellHandle, event);
    },

    read: readShell,

    surface: resolveSurface,

    surfaces(): readonly Surface[] {
      const ids = readShell()?.data.surfaceIds ?? [];
      return ids.flatMap((id) => {
        const surface = resolveSurface(id);
        return surface ? [surface] : [];
      });
    },

    readSurface<D = Record<string, unknown>>(ref: string) {
      if (stopped) return undefined;
      return sys.read({ ref }) as { readonly at?: string; readonly data: D } | undefined;
    },

    sendToSurface: deliver,

    entityOpening: () => (shellHandle && !stopped ? sys.read(sys.child(shellHandle, 'entityOpening')) : undefined),

    onEvent(listener) {
      observers.add(listener);
      return { unsubscribe: () => void observers.delete(listener) };
    },
  };

  return runtime;
}
