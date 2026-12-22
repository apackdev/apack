// The surfaces packs bring: running the frontend loader as the connection comes and goes, taking a pack's surfaces in,
// replacing and removing them, and settling the requests that waited for one.
import { splitRef } from '@apackdev/sdk/ids';
import { getEligibleSurface, selectSurfaceDeclaration } from '../../../fe/surface-selection.ts';
import { packFrontendsPending, type ShellHandlers, type ShellScope } from './shell-scope.ts';
import { askedAgain } from './surface-requests.ts';
import { withHostLast } from './surfaces.ts';
import type { ShellContext, WaitingRequest } from './types.ts';

export const packSurfaceHandlers = ({ packs, catalog, currentSurface, defaultSurfaceId, unavailable, refuse }: ShellScope) =>
  ({
    SURFACE_DECLARATIONS_CHANGED: (_event, { data, raise, tell, child }) => {
      const claimed = defaultSurfaceId(data);
      const patch: Partial<ShellContext> = { defaultSurfaceId: claimed };
      if (data.wantsDefaultSurface && !data.pendingSurfaceId && claimed) {
        raise({ type: 'SELECT_SURFACE_BY_SHELL', surface: claimed });
      }
      // A frontend may be admitted before its declaration frame reaches this window. Reconcile
      // from accepted bindings when that frame arrives, without keeping a second pending inventory.
      const bindings = packs.surfaceBindings();
      const changedOwners = new Set(
        [...bindings]
          .filter(
            ([ref, accepted]) =>
              accepted.registrationId
              && getEligibleSurface(catalog, bindings, ref)
              && (!data.surfaceIds.includes(ref) || data.acceptedPackRuntimes[accepted.packId] !== accepted.registrationId),
          )
          .map(([, accepted]) => accepted.packId),
      );
      const pending = new Set<string>();
      for (const packId of changedOwners) {
        const accepted = [...bindings.values()].filter((binding) => binding.packId === packId);
        if (!accepted.every((binding) => getEligibleSurface(catalog, bindings, binding.binding.id))) continue;
        pending.add(packId);
        raise({
          type: 'PACK_FRONTEND_LOADED',
          packId,
          registrationId: accepted[0]!.registrationId!,
          surfaceIds: accepted.map((binding) => binding.binding.id),
        });
      }
      const waiting: WaitingRequest[] = [];
      for (const request of data.awaitingSurface) {
        if (currentSurface(data, request.surface)) {
          raise(askedAgain(request));
        } else if (
          unavailable(request.surface)
          || (catalog.status() === 'ready' && !packFrontendsPending(data) && !pending.has(splitRef(request.surface)?.packId ?? ''))
        ) {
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

    BUS_SUBSCRIBED: (_event, { data, tell, child }) => {
      if (!data.packFrontendsNeedRefresh) {
        for (const packId of data.packsWithFrontend) {
          const registrationId = data.acceptedPackRuntimes[packId]!;
          tell({ peer: 'shellHost' }, { type: 'ANNOUNCE_PACK_READY', packId, registrationId });
        }
      }
      if (data.packLoadRunning) {
        return { data: { busSubscribed: true, packLoadQueued: true } };
      }
      tell(child('packLoader'), {
        type: 'START',
        acceptedPackRuntimes: data.acceptedPackRuntimes,
        refresh: data.packFrontendsNeedRefresh,
      });
      return { data: { busSubscribed: true, packLoadRunning: true, packLoadQueued: false } };
    },

    BUS_CONNECTION_LOST: (_event, { tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      // Stop the attempt, not the accepted frontend. The next authoritative read determines removals.
      tell(child('packLoader'), { type: 'STOP' });
      return {
        data: {
          busSubscribed: false,
          packLoadRunning: false,
          packLoadQueued: false,
          packFrontendsNeedRefresh: true,
          packsUnloadedWhileLoading: [],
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

    PACK_RUNTIMES_UPDATED: (event, { data, raise, tell, child }) => {
      const { runtimes } = event;
      const accepted = data.acceptedPackRuntimes;
      tell(child('entityOpening'), { type: 'RUNTIMES_UPDATED', runtimes });
      if (
        data.packFrontendsNeedRefresh
        || Object.keys(accepted).length !== Object.keys(runtimes).length
        || Object.entries(runtimes).some(([id, revision]) => accepted[id] !== revision)
      ) {
        raise({ type: 'LOAD_PACK_FRONTENDS' });
      }
    },

    PACK_FRONTENDS_SETTLED: (event, { data, raise, tell, child }) => {
      const { loadedPacksError, failedPacks } = event;
      const refresh = data.packFrontendsNeedRefresh && (!!loadedPacksError || !!failedPacks?.length);
      const patch: Partial<ShellContext> = { packFrontendsNeedRefresh: refresh };

      // A refused replacement unloads the frontend it would have replaced: that one no longer matches what this
      // connection runs, its systems were never told it is ready, and its settings binding ended with the
      // previous connection. The next run loads the pack afresh.
      const refusedIncumbents = (failedPacks ?? []).map((failed) => failed.packId).filter((id) => id in data.acceptedPackRuntimes);
      const acceptedPackRuntimes = Object.fromEntries(
        Object.entries(data.acceptedPackRuntimes).filter(([id]) => !refusedIncumbents.includes(id)),
      );
      for (const packId of refusedIncumbents) {
        raise({ type: 'PACK_SURFACES_UNLOADED', packId, refused: true });
      }

      // Every result of the run that finished has arrived, so nothing is left to drop
      if (data.packsUnloadedWhileLoading.length > 0) patch.packsUnloadedWhileLoading = [];

      if (data.packLoadQueued) {
        patch.packLoadQueued = false;
        tell(child('packLoader'), { type: 'START', acceptedPackRuntimes, refresh });
      } else {
        patch.packLoadRunning = false;
        tell(child('packLoader'), { type: 'STOP' });
        // Loading has settled: a surface still asked for is one no loaded pack provides
        if (data.awaitingSurface.length > 0 && catalog.status() !== 'loading') {
          const refused = data.awaitingSurface;
          patch.awaitingSurface = [];
          for (const request of refused) refuse({ tell, child }, request);
        }
      }

      if (loadedPacksError) {
        const firstRead = !data.loadedPacksRead;
        if (firstRead) {
          tell(
            { peer: 'shellNotify' },
            {
              type: 'ERROR',
              title: "Add-on packs couldn't be loaded",
              detail: loadedPacksError,
              warn: ['[shell] Failed to read the loaded packs:', loadedPacksError],
            },
          );
        } else {
          tell(
            { peer: 'shellNotify' },
            {
              type: 'WARN',
              args: ['[shell] Failed to read the loaded packs:', loadedPacksError],
            },
          );
        }
      } else if (!data.loadedPacksRead) {
        patch.loadedPacksRead = true;
      }

      if (failedPacks?.length) {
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

      // The pack was unloaded while its frontend was loading: keep its surfaces out, since nothing would ever take
      // them out again, and undo what the load registered
      if (data.packsUnloadedWhileLoading.includes(packId)) {
        tell({ peer: 'shellHost' }, { type: 'UNLOAD_PACK', packId });
        return {
          data: {
            packsUnloadedWhileLoading: data.packsUnloadedWhileLoading.filter((id) => id !== packId),
          },
        };
      }

      // A newer acceptance already replaced this one: the event is stale, and its successor merges instead
      if (
        packSurfaceIds?.some((id) => {
          const accepted = packs.surfaceBindings().get(id);
          return accepted?.registrationId !== undefined && accepted.registrationId !== registrationId;
        })
      )
        return;

      if (packSurfaceIds?.some((id) => !getEligibleSurface(catalog, packs.surfaceBindings(), id))) {
        // The catalog explicitly disabled the pack while its frontend loaded: take the committed frontend back
        // out, since nothing else would. When the declaration hasn't arrived in the catalog yet (newly installed)
        // or the catalog is still settling, leave the binding in place until the catalog catches up.
        const withdrawn =
          catalog.status() === 'ready'
          && packSurfaceIds.some((id) => {
            const decl = selectSurfaceDeclaration(catalog, id);
            return decl !== undefined && decl.enabled !== true;
          });
        if (withdrawn) raise({ type: 'PACK_SURFACES_UNLOADED', packId, refused: true });
        return;
      }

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
          : surfaceIds[0]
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
      const { packId, refused } = event;
      tell(child('entityOpening'), { type: 'UNLOADED', packId });
      const removedSurfaceIds = data.surfaceIds.filter((id) => id.startsWith(`${packId}/`));

      const patch: Partial<ShellContext> = {
        acceptedPackRuntimes: Object.fromEntries(Object.entries(data.acceptedPackRuntimes).filter(([id]) => id !== packId)),
      };
      if (data.packsWithFrontend.includes(packId)) {
        patch.packsWithFrontend = data.packsWithFrontend.filter((id) => id !== packId);
      }
      if (!refused && data.packLoadRunning && !data.packsUnloadedWhileLoading.includes(packId)) {
        patch.packsUnloadedWhileLoading = [...data.packsUnloadedWhileLoading, packId];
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
      const activeSurfaceId = needsNavigate ? (remaining[0] ?? data.activeSurfaceId) : data.activeSurfaceId;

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
