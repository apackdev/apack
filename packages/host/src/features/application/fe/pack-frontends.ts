// Loading the frontends of the packs the backend runs, one at a time: those this window hasn't, those that run again
// since it had them, and, after a reconnect, all of them.
import { Cancelled, state } from '@apackdev/state';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { ShellClient } from '../../../fe/client.ts';
import type { ShellPackFrontends } from '../../../fe/pack-frontends.ts';
import type { ShellSurfaceCatalog } from '../../../fe/surface-selection.ts';

export type PackFrontendLoaderEvent = { type: 'START'; acceptedPackRuntimes: Record<string, string>; refresh: boolean } | { type: 'STOP' };

export type PackFrontendLoaderReport =
  | { type: 'PACK_SURFACES_UNLOADED'; packId: string }
  | { type: 'PACK_FRONTEND_LOADED'; packId: string; registrationId: string; surfaceIds: string[] | null }
  | { type: 'PACK_FRONTENDS_SETTLED'; failedPacks: { packId: string; error: string }[] };

export type PackFrontendLoaderShape = {
  data: {
    acceptedPackRuntimes: Record<string, string>;
    refresh: boolean;
  };
  reports: PackFrontendLoaderReport;
  states: {
    idle: {};
    loading: {};
  };
};

/** A pack that stops, or runs anew, while a run is under way is the next run's: the shell queues one for each change */
export function createPackFrontendLoaderState(catalog: Pick<ShellSurfaceCatalog, 'running'>, packFrontends: ShellPackFrontends) {
  return state<PackFrontendLoaderShape, PackFrontendLoaderEvent>()({
    initial: 'idle',
    data: {
      acceptedPackRuntimes: {},
      refresh: false,
    },
    on: {
      START: (event) => ({
        at: 'loading',
        data: {
          acceptedPackRuntimes: event.acceptedPackRuntimes,
          refresh: event.refresh,
        },
      }),
      STOP: () => ({ at: 'idle' }),
    },
    states: {
      idle: {},
      loading: {
        run: async ({ data, outside, report }) => {
          const failedPacks: { packId: string; error: string }[] = [];
          for (const pack of catalog.running()) {
            if (!data.refresh && data.acceptedPackRuntimes[pack.id] === pack.registrationId) continue;
            const running = () => catalog.running().find(({ id }) => id === pack.id)?.registrationId;
            if (running() !== pack.registrationId) continue;
            try {
              // null: the pack has no frontend code, so there's nothing to merge or ask startup data for
              const surfaces = await outside((signal) => packFrontends.load(pack, signal));
              if (running() === pack.registrationId) {
                report({
                  type: 'PACK_FRONTEND_LOADED',
                  packId: pack.id,
                  registrationId: pack.registrationId,
                  surfaceIds: surfaces ? surfaces.map((surface) => surface.id) : null,
                });
              } else if (running() === undefined) {
                // It stopped while its frontend loaded, and nothing else would take out what the load registered
                report({ type: 'PACK_SURFACES_UNLOADED', packId: pack.id });
              }
            } catch (err: unknown) {
              if (err instanceof Cancelled) throw err;
              if (running() === pack.registrationId) failedPacks.push({ packId: pack.id, error: errorMessage(err) });
            }
          }

          report({ type: 'PACK_FRONTENDS_SETTLED', failedPacks });
          return { at: 'idle' };
        },
        failed: () => ({ at: 'idle' }),
      },
    },
  });
}

export type PackFrontendLoaderState = ReturnType<typeof createPackFrontendLoaderState>;

/**
 * Asks a pack's systems for their startup data. A connection's CLIENT_CONNECTED skips the systems of every pack
 * with frontend code, the ones the app ships included, since that frontend loads after it; each is asked for once
 * its load finished, whether it added surfaces or not, so its systems without surfaces get it too.
 */
export function announcePackClientReady(client: ShellClient, packId: string, registrationId: string): void {
  client.packClientReady(packId, registrationId).catch((err: unknown) => {
    console.warn(`[shell] Couldn't request startup data for pack ${packId}:`, err);
  });
}
