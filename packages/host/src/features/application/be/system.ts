// The host's `application` feature on the backend: the app shell's own state, which surfaces' sidebar tabs show and
// the surface the user last had open. It lives in AppState because no pack owns the shell; the renderer's
// application actor is its surface.
import type { IncomingOnlyEventsOf } from '@apackdev/sdk/events';
import type { HostLifecycleEvents, StateMatchesContract } from '@apackdev/sdk/framework';
import { splitRef } from '@apackdev/sdk/define';
import { appState } from '../../../app-state/index.ts';
import type { PackRegistry } from '../../../packs/registry.ts';
import { hostState } from '../../../state.ts';
import type { Contract } from './contract.ts';

/** Which surfaces' tabs show, by ref: each feature's declared default, with the user's own choices over it */
export function surfaceVisibility(registry: Pick<PackRegistry, 'surfaceDefaults'>): Record<string, boolean> {
  return { ...registry.surfaceDefaults(), ...appState.get().surfaceVisibility };
}

type ApplicationEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'SEND_STATE' }>;

/**
 * The host `application` system over the packs in `registry`. It records the user's choices, and sends the application
 * surface the visibility again when a choice or a pack's defaults change.
 */
export function createApplicationSystem(registry: Pick<PackRegistry, 'surfaceDefaults'>) {
  return hostState<{}, ApplicationEvent, {}>()({
    on: {
      SET_SURFACE_VISIBILITY: (event, { broadcast }) => {
        // A surface that isn't a ref names no surface, so nothing could ever read the choice back
        if (splitRef(event.surface) === undefined) return;
        appState.update({ surfaceVisibility: { ...appState.get().surfaceVisibility, [event.surface]: event.visible } });
        broadcast('application', { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: surfaceVisibility(registry) });
      },
      SET_LAST_ACTIVE_SURFACE: (event) => {
        if (splitRef(event.surface) === undefined) return;
        appState.update({ lastActiveSurface: event.surface });
      },
      // A pack coming or going brings or takes its features' defaults
      SEND_STATE: (_event, { broadcast }) => {
        broadcast('application', { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: surfaceVisibility(registry) });
      },
    },
  });
}

const _contractMatches: StateMatchesContract<ReturnType<typeof createApplicationSystem>, Contract> = true;
void _contractMatches;
