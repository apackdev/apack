// The surfaces packs bring: running the frontend loader as the connection comes and goes, taking a pack's surfaces in,
// replacing and removing them, and settling the requests that waited for one.
import type { AppSettingsPage } from '@apackdev/sdk/fe';
import { splitRef } from '@apackdev/sdk/ids';
import { HOST } from '../../../refs.ts';
import { attentionLeft } from './attention.ts';
import { offered } from './palette/handlers.ts';
import { packFrontendsPending, type ShellHandlers, type ShellScope } from './shell-scope.ts';
import { askedAgain } from './surface-requests.ts';
import { firstShown, isHostSurface, withHostLast } from './surfaces.ts';
import type { ShellContext, WaitingRequest } from './types.ts';

export const packSurfaceHandlers = ({
  packs,
  catalog,
  settings,
  currentSurface,
  defaultSurfaceId,
  unavailable,
  refuse,
  mayWelcome,
}: ShellScope) =>
  ({
    SURFACE_DECLARATIONS_CHANGED: (_event, { data, raise, tell, child }) => {
      const claimed = defaultSurfaceId(data);
      const patch: Partial<ShellContext> = {
        defaultSurfaceId: claimed,
        ...offered({ catalog, settings }),
        ...attentionLeft(data, catalog),
      };
      if (data.wantsDefaultSurface && !data.pendingSurfaceId && claimed) {
        raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: claimed });
      }
      const ready = catalog.status() === 'ready';
      let loading = packFrontendsPending(data);
      if (ready) {
        const running = new Map(catalog.running().map((pack) => [pack.id, pack.registrationId]));
        for (const packId of Object.keys(data.acceptedPackRuntimes)) {
          if (!running.has(packId)) raise({ type: 'PACK_SURFACES_UNLOADED', packId });
        }
        if (data.packFrontendsNeedRefresh || [...running].some(([id, registration]) => data.acceptedPackRuntimes[id] !== registration)) {
          raise({ type: 'LOAD_PACK_FRONTENDS' });
          loading = true;
        }
      }
      const waiting: WaitingRequest[] = [];
      for (const request of data.awaitingSurface) {
        if (currentSurface(data, request.surface)) {
          raise(askedAgain(request));
        } else if (unavailable(request.surface) || (ready && !loading)) {
          refuse({ tell, child }, request);
        } else {
          waiting.push(request);
        }
      }
      patch.awaitingSurface = waiting;
      if (data.pendingSurfaceId) {
        if (unavailable(data.pendingSurfaceId)) patch.pendingSurfaceId = null;
        else if (currentSurface(data, data.pendingSurfaceId)) {
          raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: data.pendingSurfaceId });
        }
      }
      tell(child('entityOpening'), { type: 'CHANGED' });
      return { data: patch };
    },

    BUS_SUBSCRIBED: (_event, { raise }) => {
      raise({ type: 'LOAD_PACK_FRONTENDS' });
      return { data: { busSubscribed: true } };
    },

    BUS_CONNECTION_LOST: (_event, { tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      // The frontends this window has stay up: what the backend runs once it is back says which of them go
      tell(child('packLoader'), { type: 'STOP' });
      return {
        data: {
          busSubscribed: false,
          packLoadRunning: false,
          packLoadQueued: false,
          packFrontendsNeedRefresh: true,
        },
      };
    },

    LOAD_PACK_FRONTENDS: (_event, { data, tell, child }) => {
      if (!data.busSubscribed) return;
      if (data.packLoadRunning) {
        return { data: { packLoadQueued: true } };
      }
      tell(child('packLoader'), {
        type: 'START',
        acceptedPackRuntimes: data.acceptedPackRuntimes,
        refresh: data.packFrontendsNeedRefresh,
      });
      return { data: { packLoadRunning: true, packLoadQueued: false } };
    },

    PACK_FRONTENDS_SETTLED: (event, { data, raise, tell, child }) => {
      const { failedPacks } = event;
      const refresh = data.packFrontendsNeedRefresh && failedPacks.length > 0;
      const patch: Partial<ShellContext> = { packFrontendsNeedRefresh: refresh, packFrontendsLoaded: true };

      // A refused replacement unloads the frontend it would have replaced: that one isn't of the pack the backend runs,
      // whose systems were never told it is ready. The next run loads the pack afresh.
      const refusedIncumbents = failedPacks.map((failed) => failed.packId).filter((id) => id in data.acceptedPackRuntimes);
      const acceptedPackRuntimes = Object.fromEntries(
        Object.entries(data.acceptedPackRuntimes).filter(([id]) => !refusedIncumbents.includes(id)),
      );
      for (const packId of refusedIncumbents) {
        raise({ type: 'PACK_SURFACES_UNLOADED', packId });
      }

      if (data.packLoadQueued) {
        patch.packLoadQueued = false;
        tell(child('packLoader'), { type: 'START', acceptedPackRuntimes, refresh });
      } else {
        patch.packLoadRunning = false;
        tell(child('packLoader'), { type: 'STOP' });
        // Outside onboarding nothing takes it
        if (!mayWelcome({ ...data, ...patch })) raise({ type: 'ONBOARDING_COMPLETE' });
        // Where no pack brought a surface the window opened with Settings, whose page of the packs says why none runs
        const isBare = packs.getRegisteredSurfaces().every(({ id }) => isHostSurface(id));
        if (!data.packFrontendsLoaded && isBare && data.activeSurfaceId === HOST.settings) {
          tell(
            { peer: 'shellDeliver' },
            { type: 'DELIVER', ref: HOST.settings, event: { type: 'PAGE.OPEN', page: 'packs' satisfies AppSettingsPage } },
          );
        }
        // Loading has settled: a surface still asked for is one no loaded pack provides
        if (data.awaitingSurface.length > 0 && catalog.status() !== 'loading') {
          const refused = data.awaitingSurface;
          patch.awaitingSurface = [];
          for (const request of refused) refuse({ tell, child }, request);
        }
      }

      if (failedPacks.length > 0) {
        const names = failedPacks.map((p) => p.packId).join(', ');
        const reason = (p: { packId: string; error: string }) =>
          refusedIncumbents.includes(p.packId) ? `${p.error} Its previous frontend was unloaded.` : p.error;
        const details = failedPacks.map((p) => `${p.packId}: ${reason(p)}`).join('\n');
        tell(
          { peer: 'shellNotify' },
          {
            type: 'ERROR',
            title: `Couldn't load ${names}`,
            detail: failedPacks.map(reason).join('\n'),
            warn: [`[shell] Failed to load the frontend of ${names}:\n${details}`],
          },
        );
      }

      return { data: patch };
    },

    PACK_FRONTEND_LOADED: (event, { data, raise, tell }) => {
      const { packId, registrationId, surfaceIds: packSurfaceIds } = event;

      const previous = data.surfaceIds.filter((id) => id.startsWith(`${packId}/`));
      const newSurfaceIds = packSurfaceIds ?? [];

      if (previous.length > 0) {
        // Stop replaced surfaces first so `onExit` runs and their refs are released before starting replacements.
        tell(
          { peer: 'shellLifecycle' },
          {
            type: 'STOP_FOR_RELOAD',
            stopIds: previous,
            packId,
            registrationId,
            surfaceIds: packSurfaceIds,
          },
        );
        return;
      }

      if (newSurfaceIds.length > 0) {
        // Start new surfaces in `sys` before committing `data.surfaceIds` so every subscriber sees running states.
        tell(
          { peer: 'shellLifecycle' },
          {
            type: 'START_PACK_SURFACES',
            surfaceIds: newSurfaceIds,
            packId,
            registrationId,
            packSurfaceIds,
          },
        );
        return;
      }

      raise({ type: '_COMMIT_PACK_FRONTEND', packId, registrationId, surfaceIds: packSurfaceIds });
    },

    _START_PACK_SURFACES: (event, { raise, tell }) => {
      const newSurfaceIds = event.surfaceIds ?? [];
      if (newSurfaceIds.length > 0) {
        tell(
          { peer: 'shellLifecycle' },
          {
            type: 'START_PACK_SURFACES',
            surfaceIds: newSurfaceIds,
            packId: event.packId,
            registrationId: event.registrationId,
            packSurfaceIds: event.surfaceIds,
          },
        );
        return;
      }
      raise({ type: '_COMMIT_PACK_FRONTEND', packId: event.packId, registrationId: event.registrationId, surfaceIds: event.surfaceIds });
    },

    _COMMIT_PACK_FRONTEND: (event, { data, raise, tell }) => {
      const { packId, registrationId, surfaceIds: packSurfaceIds } = event;
      const acceptedPackRuntimes = { ...data.acceptedPackRuntimes, [packId]: registrationId };

      // Only an accepted load reaches this point. Replace this owner's surfaces together;
      // failed candidates never retire the incumbent or disturb its selection.
      const previous = data.surfaceIds.filter((id) => id.startsWith(`${packId}/`));
      const retained = data.surfaceIds.filter((id) => !id.startsWith(`${packId}/`));
      const newSurfaceIds = packSurfaceIds ?? [];
      const firstPrevious = data.surfaceIds.findIndex((id) => id.startsWith(`${packId}/`));
      const position = firstPrevious < 0 ? retained.length : firstPrevious;
      const surfaceIds = withHostLast([...retained.slice(0, position), ...newSurfaceIds, ...retained.slice(position)]);
      const claimed = defaultSurfaceId({ surfaceIds, acceptedPackRuntimes });
      const replacingActive = previous.includes(data.activeSurfaceId);
      const activeSurfaceId = replacingActive
        ? newSurfaceIds.includes(data.activeSurfaceId)
          ? data.activeSurfaceId
          : firstShown({ packs, catalog }, surfaceIds, data.surfaceVisibility)
        : data.activeSurfaceId;

      const surfaceGenerations: Record<string, number> = { ...data.surfaceGenerations };
      for (const nextId of newSurfaceIds) {
        surfaceGenerations[nextId] = (data.surfaceGenerations[nextId] ?? 0) + 1;
      }

      const packsWithFrontend =
        packSurfaceIds === null
          ? data.packsWithFrontend.filter((id) => id !== packId)
          : data.packsWithFrontend.includes(packId)
            ? [...data.packsWithFrontend]
            : [...data.packsWithFrontend, packId];

      const patch: Partial<ShellContext> = {
        surfaceIds,
        surfaceGenerations,
        acceptedPackRuntimes,
        packsWithFrontend,
        defaultSurfaceId: claimed,
        ...(activeSurfaceId ? { activeSurfaceId } : {}),
      };

      if (newSurfaceIds.length > 0) {
        const ownsAppLayout = data.ownsLastActiveSurface;
        for (const id of newSurfaceIds) {
          tell(
            { peer: 'shellDeliver' },
            {
              type: 'DELIVER',
              ref: id,
              event: { type: 'SURFACE_STARTED', ownsAppLayout },
            },
          );
        }
        if (replacingActive && activeSurfaceId) {
          tell(
            { peer: 'shellDeliver' },
            {
              type: 'DELIVER',
              ref: activeSurfaceId,
              event: { type: 'SURFACE_ACTIVATED' },
            },
          );
        }
        const added = new Set<string>(newSurfaceIds);
        if (claimed && added.has(claimed)) {
          patch.wantsDefaultSurface = false;
          if (data.wantsDefaultSurface && !data.pendingSurfaceId) {
            raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: claimed });
          }
        }
        const pending = data.pendingSurfaceId;
        if (pending && added.has(pending)) raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: pending });

        // Surfaces asked to open while their pack loaded open now, with their events
        const arrived = data.awaitingSurface.filter((work) => added.has(work.surface));
        if (arrived.length > 0) {
          patch.awaitingSurface = data.awaitingSurface.filter((work) => !added.has(work.surface));
          for (const request of arrived) raise(askedAgain(request));
        }
      } else if (replacingActive && activeSurfaceId) {
        tell(
          { peer: 'shellDeliver' },
          {
            type: 'DELIVER',
            ref: activeSurfaceId,
            event: { type: 'SURFACE_ACTIVATED' },
          },
        );
      }

      if (packSurfaceIds !== null && data.busSubscribed) {
        tell({ peer: 'shellHost' }, { type: 'ANNOUNCE_PACK_READY', packId, registrationId });
      }

      return { data: patch };
    },

    PACK_SURFACES_UNLOADED: (event, { data, tell, child }) => {
      const { packId } = event;
      tell(child('entityOpening'), { type: 'UNLOADED', packId });
      const removedSurfaceIds = data.surfaceIds.filter((id) => id.startsWith(`${packId}/`));

      const patch: Partial<ShellContext> = {
        acceptedPackRuntimes: Object.fromEntries(Object.entries(data.acceptedPackRuntimes).filter(([id]) => id !== packId)),
      };
      if (data.packsWithFrontend.includes(packId)) {
        patch.packsWithFrontend = data.packsWithFrontend.filter((id) => id !== packId);
      }
      if (data.awaitingSurface.some((work) => splitRef(work.surface)?.packId === packId)) {
        patch.awaitingSurface = data.awaitingSurface.filter((work) => splitRef(work.surface)?.packId !== packId);
      }

      if (removedSurfaceIds.length === 0) {
        tell({ peer: 'shellHost' }, { type: 'UNLOAD_PACK', packId });
        return { data: patch };
      }

      const removeSet = new Set(removedSurfaceIds);
      const remaining = data.surfaceIds.filter((id) => !removeSet.has(id));
      const surfaceVisibility = { ...data.surfaceVisibility };
      for (const id of removedSurfaceIds) {
        delete surfaceVisibility[id];
      }

      const needsNavigate = removeSet.has(data.activeSurfaceId);
      const activeSurfaceId = needsNavigate
        ? (firstShown({ packs, catalog }, remaining, surfaceVisibility) ?? data.activeSurfaceId)
        : data.activeSurfaceId;

      patch.surfaceIds = remaining;
      patch.surfaceVisibility = surfaceVisibility;
      patch.activeSurfaceId = activeSurfaceId;
      patch.defaultSurfaceId = defaultSurfaceId({ surfaceIds: remaining, acceptedPackRuntimes: patch.acceptedPackRuntimes! });

      tell(
        { peer: 'shellLifecycle' },
        {
          type: 'UNLOAD_PACK_SURFACES',
          surfaceIds: removedSurfaceIds,
          packId,
          ...(needsNavigate ? { activateId: activeSurfaceId } : {}),
        },
      );

      return { data: patch };
    },

    _FINISH_PACK_UNLOAD: (event, { tell }) => {
      tell({ peer: 'shellHost' }, { type: 'UNLOAD_PACK', packId: event.packId });
      if (event.activateId) {
        tell(
          { peer: 'shellDeliver' },
          {
            type: 'DELIVER',
            ref: event.activateId,
            event: { type: 'SURFACE_ACTIVATED' },
          },
        );
      }
    },
  }) satisfies ShellHandlers;
