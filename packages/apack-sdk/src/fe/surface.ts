import type { AnyState } from '@apackdev/state';
import type { FeatureRef } from '../ids/refs.ts';
import type { Component } from 'vue';
import type { SurfaceChrome } from './chrome.ts';

type RouteName = string;
export type RouteComponents = Record<RouteName, Component>;

/** A surface as a pack's frontend registers it. It runs under its feature's ref */
export type SurfaceDefinition = Omit<Surface, 'id'>;

/**
 * What the app's shell tells every surface's machine about the surface itself:
 *
 * - `SURFACE_STARTED`, once, as the surface starts (each time it does, a pack's reload included) and before anything
 *   else reaches it. It is where a surface asks for what it starts from. It carries `ownsAppLayout`, which is what a
 *   surface drawn in more than one window needs to know: every window has its own copy of the window storage, so two of
 *   them keeping a layout under one name is two writers and the last one wins. The window that owns the app's layout is
 *   the one that may write it; a popout observes and writes none. It is the same fact the shell records the last-open
 *   surface by, so the two cannot disagree.
 * - `SURFACE_ACTIVATED` and `SURFACE_DEACTIVATED`, as the surface becomes the one shown and stops being it.
 */
export type SurfaceLifecycleEvent =
  | { type: 'SURFACE_STARTED'; ownsAppLayout: boolean }
  | { type: 'SURFACE_ACTIVATED' }
  | { type: 'SURFACE_DEACTIVATED' };

/** A registered surface: its definition, at its ref */
export interface Surface {
  /** The surface's ref, `<packId>/<featureId>` (the host's own under `host`) */
  id: FeatureRef;
  label: string;
  isPinned?: boolean;
  state: AnyState;
  /** Declarative breadcrumbs and context menu for `@apackdev/state` surfaces. */
  chrome?: SurfaceChrome<never>;
  icon?: Component;
  canvas?: Component | RouteComponents;
  panel?: Component;
  /**
   * Offers this surface's `panel` for surfaces that have none of their own. The app shows it in their place while
   * `isShown` holds of this surface's state, and its menu item (`label`) sends this surface `toggle`. The app asks
   * only through these, never reading the surface's state itself. `isShown` is handed what a component reads the
   * surface with (`useState`): where its machine is, as a path, and what it holds.
   */
  fallbackPanel?: {
    label: string;
    isShown: (state: { readonly at: string; readonly data: unknown }) => boolean;
    toggle: { type: string };
  };
  chat?: Component;
  options?: {
    headerClass?: string;
  };
}
