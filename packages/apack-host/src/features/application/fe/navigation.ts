// Which surface is open: a person's choice, the shell's own, the tab beside it, and back and forward inside it.
import { surfaceNavigationItems } from '../../../fe/surface-navigation.ts';
import { chatRestored } from './layout.ts';
import { saved } from './panels.ts';
import type { ShellHandlers, ShellHandlerScope, ShellScope } from './shell-scope.ts';
import { supersedeWaitingOpens } from './surface-requests.ts';
import { historyAfter, neighbourOf } from './surfaces.ts';
import type { ShellContext } from './types.ts';

export const navigationHandlers = ({ packs, catalog, storage, currentSurface }: ShellScope) => {
  /**
   * What opening the surface at `ref` changes, or nothing when it isn't here. It is told it is open and the one before
   * it that it no longer is, a main window's choice is kept for the next launch, and a maximized chat makes room for it.
   */
  const opened = (
    { data, tell }: Pick<ShellHandlerScope, 'data' | 'tell'>,
    ref: string,
    historyIndex?: number,
  ): Partial<ShellContext> | undefined => {
    const surface = currentSurface(data, ref);
    if (!surface) return undefined;
    const patch: Partial<ShellContext> = {
      activeSurfaceId: surface.id,
      defaultToggles: { ...data.defaultToggles, canvas: false },
      pendingSurfaceId: null,
      wantsDefaultSurface: false,
    };
    if (data.panelSizes.chatMaximized) patch.panelSizes = saved(storage, chatRestored(data.panelSizes));
    if (data.activeSurfaceId !== surface.id) {
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: data.activeSurfaceId, event: { type: 'SURFACE_DEACTIVATED' } });
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: surface.id, event: { type: 'SURFACE_ACTIVATED' } });
      Object.assign(patch, historyAfter(data, ref, historyIndex));
    }
    // Also when it was open: until a pack brings the surface to open with, the one that is drawn is nobody's choice
    if (data.ownsLastActiveSurface) tell('application', { type: 'SET_LAST_ACTIVE_SURFACE', surface: surface.id });
    return patch;
  };

  /** The tab beside the open one, of those that show */
  const beside = (data: ShellHandlerScope['data'], direction: 'up' | 'down') =>
    neighbourOf(
      surfaceNavigationItems(catalog, packs.surfaceBindings(), data.surfaceVisibility).filter(
        (surface) => surface.visible && surface.loaded,
      ),
      data.activeSurfaceId,
      direction,
    );

  return {
    SELECT_SURFACE: (event, { data, tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      return {
        data: {
          awaitingSurface: supersedeWaitingOpens(data.awaitingSurface),
          ...opened({ data, tell }, event.surface, event.historyIndex),
        },
      };
    },

    SELECT_SURFACE_BY_SHELL: (event, { data, tell }) => {
      const patch = opened({ data, tell }, event.surface);
      if (patch) return { data: patch };
    },

    SWITCH_SURFACE_UP: (_event, { data, raise }) => {
      const next = beside(data, 'up');
      if (next) raise({ type: 'SELECT_SURFACE', surface: next.id });
    },

    SWITCH_SURFACE_DOWN: (_event, { data, raise }) => {
      const next = beside(data, 'down');
      if (next) raise({ type: 'SELECT_SURFACE', surface: next.id });
    },

    NAVIGATE_BACK: (event, { data, tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: data.activeSurfaceId, event: { type: event.type } });
    },

    NAVIGATE_FORWARD: (event, { data, tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: data.activeSurfaceId, event: { type: event.type } });
    },

    TRAIL_CLICK: (event, { data, tell, child }) => {
      tell(child('entityOpening'), { type: 'CANCEL' });
      const ref = data.defaultToggles.canvas ? (data.defaultSurfaceId ?? data.activeSurfaceId) : data.activeSurfaceId;
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref, event });
    },

    DEFAULT_TOGGLE: (_event, { data }) => ({
      data: {
        defaultToggles: { canvas: !data.defaultToggles.canvas },
      },
    }),

    SURFACE_VISIBILITY_UPDATED: (event) => ({ data: { surfaceVisibility: event.surfaceVisibility } }),

    SET_SURFACE_VISIBILITY: (event, { data, tell }) => {
      const { surface, visible } = event;
      tell('application', { type: 'SET_SURFACE_VISIBILITY', surface, visible });
      return { data: { surfaceVisibility: { ...data.surfaceVisibility, [surface]: visible } } };
    },
  } satisfies ShellHandlers;
};
