// The app shell running: one per-window `@apackdev/state` `System` with the shell's state (`machine.ts`) and every host and
// pack surface in it, and what connects that system to the API client, the window and the pack frontends. Its I/O arrives
// as options (`types.ts`): the renderer composes it with the window's, a test with fakes.
import {
  system,
  windowFrame,
  type Asks,
  type Clock,
  type Defect,
  type Handle,
  type Shape,
  type State,
  type System,
  type Value,
  type ViewHost,
  type WireOrigin,
} from '@apackdev/state';
import { hostClock, isState, type Surface, type SurfaceEvent } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { _askOverClient, _CALL_KEY, newCall, senderSuffix, type Message } from '@apackdev/sdk/events';
import { reportError } from '@apackdev/sdk/logger';
import { _isFeHostBound } from '@apackdev/sdk/runtime';
import { getEligibleSurface, selectDefaultSurfaceDeclaration } from '../../../fe/surface-selection.ts';
import { notifySurfaceActor, sendToSurfaceActor } from '../../../fe/surface-delivery.ts';
import { HOST } from '../../../refs.ts';
import { attachMessageOrigin, messageOrigin } from '../../../transport/link-protocol.ts';
import { attentionOutside } from './attention.ts';
import { wallClock } from './clock.ts';
import { subscribeConnection } from './connection.ts';
import type { EntityOpeningShape, EntityOpeningState } from './entity-opening.ts';
import { pageShortcuts } from './keys.ts';
import { initialPanelSizes } from './layout.ts';
import { createShellState } from './machine.ts';
import { announcePackClientReady, type PackFrontendLoaderState } from './pack-frontends.ts';
import { offered } from './palette/handlers.ts';
import type { ShellRuntimeBridge, ShellShape } from './shell-scope.ts';
import { firstShown, withHostLast } from './surfaces.ts';
import type { ShellEvent, ShellOptions, ShellParams, SurfaceRequest } from './types.ts';

const ROLE_PEERS = ['role:brain', 'role:code'] as const;

function resolveWindowClock(override?: Clock): Clock {
  if (override) return override;
  if (_isFeHostBound()) {
    const feClock = hostClock();
    if (feClock) return feClock;
  }
  return wallClock;
}

function stripCallKey(event: SurfaceEvent): SurfaceEvent {
  if (!(_CALL_KEY in event)) return event;
  return Object.fromEntries(Object.entries(event).filter(([key]) => key !== _CALL_KEY)) as SurfaceEvent;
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

  const cleanups: Array<() => void> = [];
  const eventListeners = new Set<(record: { to: string; event: SurfaceEvent }) => void>();

  const emitObservedEvent = (to: string, event: SurfaceEvent): void => {
    if (eventListeners.size === 0) return;
    for (const listener of Array.from(eventListeners)) {
      try {
        listener({ to, event });
      } catch {}
    }
  };

  let started = false;
  let stopped = false;
  let shellHandle:
    | Handle<
        Value<ShellShape>,
        ShellEvent,
        Asks,
        {
          entityOpening: EntityOpeningState;
          packLoader: PackFrontendLoaderState;
        }
      >
    | undefined;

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

  const handleDefect = (defect: Defect): void => {
    options.onDefect?.(defect);
    const err = defect.error ?? new Error(defect.message);
    reportError({
      source: defect.ref ?? 'frontend',
      operation: 'state',
      severity: 'diagnostic',
      error: err,
    });
  };

  const sys = system({
    side: 'window',
    name: 'frontend',
    views,
    clock: resolveWindowClock(options.clock),
    ...(frame ? { frame } : {}),
    onDefect: handleDefect,
  });

  type PostCommitAction =
    | {
        kind: 'deliver';
        ref: string;
        event: SurfaceEvent;
        asker?: SurfaceRequest['sender']['asker'];
        call?: Pick<Message, 'call' | 'answering'>;
      }
    | { kind: 'announcePackReady'; packId: string; registrationId: string };
  const postCommitQueue: PostCommitAction[] = [];
  let inKernelFlush = 0;
  let flushingPostCommit = false;
  let postCommitMicrotaskScheduled = false;

  const inFlush = <T>(fn: () => T): T => {
    inKernelFlush += 1;
    try {
      return fn();
    } finally {
      inKernelFlush -= 1;
    }
  };

  const hasSurface = (ref: string): boolean => !stopped && sys.read({ ref }) !== undefined;

  const deliverSurfaceNow = (
    ref: string,
    event: SurfaceEvent,
    asker?: SurfaceRequest['sender']['asker'],
    call?: Pick<Message, 'call' | 'answering'>,
  ): void => {
    if (!hasSurface(ref)) return;
    const origin = call ? messageOrigin(call as Message) : undefined;
    const target = { send: (delivered: SurfaceEvent) => sendToSurfaceRaw(ref, delivered, origin) };
    if (asker) sendToSurfaceActor(target, ref, event, asker, call);
    else notifySurfaceActor(target, ref, event, call);
  };

  const schedulePostCommitFlush = (): void => {
    if (flushingPostCommit || postCommitMicrotaskScheduled || postCommitQueue.length === 0 || stopped) return;
    postCommitMicrotaskScheduled = true;
    queueMicrotask(() => {
      postCommitMicrotaskScheduled = false;
      if (!stopped) flushPostCommit();
    });
  };

  const flushPostCommit = (): void => {
    if (inKernelFlush > 0) {
      schedulePostCommitFlush();
      return;
    }
    if (flushingPostCommit || stopped) return;
    flushingPostCommit = true;
    try {
      while (postCommitQueue.length > 0 && !stopped) {
        const next = postCommitQueue.shift()!;
        if (next.kind === 'deliver') {
          deliverSurfaceNow(next.ref, next.event, next.asker, next.call);
        } else {
          announcePackClientReady(client, next.packId, next.registrationId);
        }
      }
    } finally {
      flushingPostCommit = false;
    }
  };

  const rawSend = sys.send.bind(sys);
  const rawSubscribe = sys.subscribe.bind(sys);

  (sys as { subscribe: System['subscribe'] }).subscribe = ((listener: Parameters<System['subscribe']>[0]) =>
    rawSubscribe((changed, fields, changes) => inFlush(() => listener(changed, fields, changes)))) as System['subscribe'];

  const sendToShell = (event: ShellEvent): void => {
    if (!shellHandle || stopped) return;
    if (inKernelFlush === 0 && !flushingPostCommit) flushPostCommit();
    emitObservedEvent(HOST.application, event as SurfaceEvent);
    rawSend(shellHandle, event);
    flushPostCommit();
  };

  const sendInternalToShell = (event: ShellEvent): void => {
    if (!shellHandle || stopped) return;
    rawSend(shellHandle, event);
  };

  (sys as { send: System['send'] }).send = ((to: Parameters<System['send']>[0], event: Parameters<System['send']>[1]) => {
    if (stopped) return;
    if (inKernelFlush === 0 && !flushingPostCommit) flushPostCommit();
    if (sys.read(to)) emitObservedEvent(to.ref, event as SurfaceEvent);
    rawSend(to, event);
    flushPostCommit();
  }) as System['send'];

  const sendToSurfaceRaw = (ref: string, event: SurfaceEvent, origin?: WireOrigin): void => {
    if (stopped || !sys.read({ ref })) return;
    emitObservedEvent(ref, event);
    sys.port.tell(ref, stripCallKey(event), origin ? { origin } : undefined);
  };

  const sendToSurface = (ref: string, event: SurfaceEvent): void => {
    if (stopped) return;
    if (inKernelFlush === 0 && !flushingPostCommit) flushPostCommit();
    sendToSurfaceRaw(ref, event);
    flushPostCommit();
  };

  // Wire upstream client transport (`tell`, `ask`, `follow`) to the frontend `System`
  cleanups.push(
    sys.attach({
      tell: (to, event, how) =>
        inFlush(() => {
          const message: Message = {
            to,
            event: event as SurfaceEvent,
            call: newCall(),
          };
          attachMessageOrigin(message, how?.origin);
          client.send(message);
        }),
      ask: (to, name, args, progress, done) =>
        inFlush(() => {
          const controller = new AbortController();
          let active = true;
          const payload = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {};
          void _askOverClient(
            client,
            to,
            { ...payload, type: name },
            {
              signal: controller.signal,
              heard: (update) => {
                if (active) progress(update);
              },
            },
          ).then(
            (outcome) => {
              if (!active) return;
              active = false;
              if (outcome.ok) done({ ok: true, value: outcome.value });
              else done({ ok: false, failure: outcome.failure });
            },
            () => {
              active = false;
            },
          );
          return () => {
            if (!active) return;
            active = false;
            controller.abort();
          };
        }),
      follow: (feature, view, args, updated, failed) =>
        inFlush(() => {
          const stop = client.watchView({ ref: feature, view, args }, (update) => {
            if (update.ok) updated(update.value);
            else failed({ kind: 'failed', message: update.error });
          });
          return { stop };
        }),
    }),
  );

  for (const peer of ROLE_PEERS) {
    const role = peer.slice('role:'.length);
    cleanups.push(
      sys.peer(peer, {
        tell: (_name, event, how) =>
          inFlush(() => {
            const targetRef = packs.designation(role);
            if (!targetRef) return;
            const message: Message = { to: targetRef, event: event as SurfaceEvent, call: newCall() };
            attachMessageOrigin(message, how?.origin);
            client.send(message);
          }),
      }),
    );
  }

  cleanups.push(
    sys.peer('shellNotify', {
      tell: (_name, raw) =>
        inFlush(() => {
          if (stopped) return;
          const event = raw as
            | { type: 'ERROR'; title: string; detail?: string; warn?: readonly unknown[] }
            | { type: 'ERROR_PAGE'; title: string; detail: import('../../../fe/client.ts').ShellFailure }
            | { type: 'WARN'; args: readonly unknown[] };
          if (event.type === 'WARN') {
            console.warn(...event.args);
          } else if (event.type === 'ERROR_PAGE') {
            notify.errorPage(event.title, event.detail);
          } else {
            if (event.warn) console.warn(...event.warn);
            notify.error(event.title, event.detail);
          }
        }),
    }),
  );

  cleanups.push(
    sys.peer('shellHost', {
      tell: (_name, raw) =>
        inFlush(() => {
          if (stopped) return;
          const event = raw as
            | { type: 'ANNOUNCE_PACK_READY'; packId: string; registrationId: string }
            | { type: 'UNLOAD_PACK'; packId: string };
          if (event.type === 'ANNOUNCE_PACK_READY') {
            // Queue behind `SURFACE_STARTED` / `SURFACE_ACTIVATED` deliveries in `postCommitQueue` so a pack's
            // surfaces always finish startup before the backend hears `packClientReady` and broadcasts back.
            postCommitQueue.push({ kind: 'announcePackReady', packId: event.packId, registrationId: event.registrationId });
            schedulePostCommitFlush();
          } else {
            packFrontends.unload(event.packId);
          }
        }),
    }),
  );

  cleanups.push(
    sys.peer('shellDeliver', {
      tell: (_name, raw) =>
        inFlush(() => {
          if (stopped) return;
          const event = raw as {
            type: 'DELIVER';
            ref: string;
            event: SurfaceEvent;
            asker?: SurfaceRequest['sender']['asker'];
            call?: Pick<Message, 'call' | 'answering'>;
          };
          // `shellDeliver` runs during kernel `flush()`, when `sys.port.tell` queues onto `outside` and returns before
          // executing the target handler. Deferring the `notifySurfaceActor`/`sendToSurfaceActor` wrapper until right
          // after the step finishes keeps `_runDelivery` active while the target surface's handler runs.
          postCommitQueue.push({ kind: 'deliver', ref: event.ref, event: event.event, asker: event.asker, call: event.call });
          schedulePostCommitFlush();
        }),
    }),
  );

  const resolveSurface = (ref: string): Surface | undefined =>
    packs.surfaceBindings().get(ref)?.binding ?? packs.getRegisteredSurfaces().find((surface) => surface.id === ref);

  cleanups.push(
    sys.peer('shellLifecycle', {
      tell: (_name, raw) =>
        inFlush(() => {
          if (stopped) return;
          const event = raw as
            | { type: 'STOP_FOR_RELOAD'; stopIds: string[]; packId: string; registrationId: string; surfaceIds: string[] | null }
            | { type: 'START_PACK_SURFACES'; surfaceIds: string[]; packId: string; registrationId: string; packSurfaceIds: string[] | null }
            | { type: 'UNLOAD_PACK_SURFACES'; surfaceIds: string[]; packId: string; activateId?: string };

          if (event.type === 'STOP_FOR_RELOAD') {
            for (const id of event.stopIds) {
              if (sys.read({ ref: id })) sys.stop({ ref: id });
            }
            sendInternalToShell({
              type: '_START_PACK_SURFACES',
              packId: event.packId,
              registrationId: event.registrationId,
              surfaceIds: event.surfaceIds,
            });
          } else if (event.type === 'START_PACK_SURFACES') {
            const surfaces: Surface[] = [];
            for (const id of event.surfaceIds) {
              const surface = resolveSurface(id);
              if (!surface) {
                throw new Error(`Surface "${id}" is not registered in the frontend pack registry`);
              }
              if (!isState(surface.state)) {
                throw new Error(`Surface "${surface.id}" must be an @apackdev/state State definition`);
              }
              surfaces.push(surface);
            }
            for (const surface of surfaces) {
              sys.start(surface.id, surface.state as State<Shape, SurfaceEvent, Asks>);
            }
            sendInternalToShell({
              type: '_COMMIT_PACK_FRONTEND',
              packId: event.packId,
              registrationId: event.registrationId,
              surfaceIds: event.packSurfaceIds,
            });
          } else {
            for (const id of event.surfaceIds) {
              if (sys.read({ ref: id })) sys.stop({ ref: id });
            }
            sendInternalToShell({
              type: '_FINISH_PACK_UNLOAD',
              packId: event.packId,
              ...(event.activateId ? { activateId: event.activateId } : {}),
            });
          }
        }),
    }),
  );

  const readShell = () => (shellHandle && !stopped ? sys.read(shellHandle) : undefined);

  const bridge: ShellRuntimeBridge = {
    data: () => readShell()?.data,
    isConnected: () => readShell()?.data.busSubscribed ?? false,
    hasSurface,
    surfaceData: (ref) => (stopped ? undefined : (sys.read({ ref }) as { data: Record<string, unknown> } | undefined)?.data),
    afterExternalStep: () => flushPostCommit(),
  };

  const shellState = createShellState(options, bridge);

  const selectedDefaultSurfaceId = (surfaceIds: readonly string[]): string | undefined => {
    const declaration = selectDefaultSurfaceDeclaration(catalog);
    const accepted = declaration ? getEligibleSurface(catalog, packs.surfaceBindings(), declaration.featureRef) : undefined;
    return accepted && surfaceIds.includes(accepted.id) ? accepted.id : undefined;
  };

  const runtime: ShellRuntime = {
    system: sys,

    start() {
      if (started || stopped) return runtime;
      started = true;

      const initialSurfaces = packs.getRegisteredSurfaces();
      const surfaceIds = withHostLast(initialSurfaces.map((surface) => surface.id));
      const initialSurfaceId =
        params.initialSurfaceId && surfaceIds.includes(params.initialSurfaceId) ? params.initialSurfaceId : undefined;
      const claimedDefaultId = selectedDefaultSurfaceId(surfaceIds) ?? null;
      const initialActiveSurfaceId = initialSurfaceId ?? claimedDefaultId ?? firstShown(options, surfaceIds, {})!;
      const ownsLastActiveSurface = params.ownsLastActiveSurface ?? true;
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

      // Start every initially registered surface directly in `sys`, then activate the active surface
      const orderedSurfaces = surfaceIds.map((id) => {
        const surface = resolveSurface(id);
        if (!surface) throw new Error(`Surface "${id}" is not registered in the frontend pack registry`);
        if (!isState(surface.state)) {
          throw new Error(`Surface "${surface.id}" must be an @apackdev/state State definition`);
        }
        return surface;
      });
      for (const surface of orderedSurfaces) {
        sys.start(surface.id, surface.state as State<Shape, SurfaceEvent, Asks>);
        deliverSurfaceNow(surface.id, { type: 'SURFACE_STARTED', ownsAppLayout: ownsLastActiveSurface });
      }
      deliverSurfaceNow(initialActiveSurfaceId, { type: 'SURFACE_ACTIVATED' });
      flushPostCommit();

      // Each window tells its own surfaces of their settings: the ones it follows are the ones they read
      cleanups.push(
        settings.onFeatureChanged((ref, value) => {
          if (hasSurface(ref)) sendToSurface(ref, { type: 'FEATURE_SETTINGS_UPDATED', settings: value });
        }),
      );

      cleanups.push(
        settings.port.subscribe(
          telling(
            () => settings.port.get<AppSettings>({ kind: 'app' })?.shortcuts,
            () => sendToShell({ type: 'SHORTCUTS_CHANGED' }),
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
          attention.onOpen((key) => sendToShell({ type: 'OPEN_ATTENTION', key })),
        );
      }

      // Subscribe to the backend connection once initial surfaces are running
      cleanups.push(
        subscribeConnection(client, {
          sendToShell: (event) => {
            sendToShell(event);
          },
          deliverToSurface: (message) => {
            const { to, event, sender } = message;
            if (!hasSurface(to)) {
              const suffix = senderSuffix(message);
              console.warn(`[shell] No surface is running at ${to} for ${event.type}${suffix && ` sent${suffix}`}`);
              return;
            }
            const asker = sender === undefined ? undefined : ({ kind: 'bus', ref: sender } as const);
            if (inKernelFlush > 0 || flushingPostCommit || postCommitQueue.length > 0) {
              postCommitQueue.push({ kind: 'deliver', ref: to, event, asker, call: message });
              flushPostCommit();
              return;
            }
            deliverSurfaceNow(to, event, asker, message);
            flushPostCommit();
          },
        }),
      );

      return runtime;
    },

    stop() {
      if (stopped) return;
      stopped = true;
      postCommitQueue.length = 0;
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
      sys.stop();
    },

    send(event: ShellEvent) {
      if (stopped || !shellHandle) return;
      sendToShell(event);
    },

    read: readShell,

    surface(ref: string): Surface | undefined {
      return resolveSurface(ref);
    },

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

    sendToSurface,

    entityOpening(): Value<EntityOpeningShape> | undefined {
      if (!shellHandle || stopped) return undefined;
      return sys.read(sys.child(shellHandle, 'entityOpening'));
    },

    onEvent(listener: (record: { to: string; event: SurfaceEvent }) => void) {
      eventListeners.add(listener);
      return {
        unsubscribe: () => {
          eventListeners.delete(listener);
        },
      };
    },
  };

  return runtime;
}
