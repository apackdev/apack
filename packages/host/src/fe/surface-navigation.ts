import type { Surface } from '@apackdev/sdk/fe';
import { HOST_PACK_ID, splitRef } from '@apackdev/sdk/define';
import { getEligibleSurface, type ShellSurfaceCatalog } from './surface-selection.ts';
import type { SurfaceFrontendBinding } from './pack-store.ts';

/** Navigation metadata does not require a machine or a view to have loaded. */
export interface SurfaceNavigationItem {
  id: Surface['id'];
  label: string;
  /** What it is for, in its pack's words */
  description: string;
  icon?: Surface['icon'];
  isPinned?: boolean;
  visible: boolean;
  /** Whether this window accepted the surface's frontend; an unloaded tab opens through the shell's wait */
  loaded: boolean;
}

/** Catalog order and visibility are independent of frontend delivery; only accepted bindings supply icons. */
export function surfaceNavigationItems(
  catalog: ShellSurfaceCatalog,
  bindings: ReadonlyMap<string, SurfaceFrontendBinding>,
  visibility: Readonly<Record<string, boolean>>,
): SurfaceNavigationItem[] {
  const items = catalog
    .surfaces()
    .filter(({ enabled }) => enabled)
    .map(({ featureRef, declaration: { label, isPinned, defaultVisible }, description }): SurfaceNavigationItem => {
      const accepted = getEligibleSurface(catalog, bindings, featureRef);
      return {
        id: featureRef,
        label,
        description,
        icon: accepted?.icon,
        loaded: accepted !== undefined,
        isPinned,
        visible: visibility[featureRef] ?? defaultVisible ?? true,
      };
    });
  const isHost = (item: SurfaceNavigationItem) => splitRef(item.id)?.packId === HOST_PACK_ID;
  const ordered = [...items.filter((item) => !isHost(item)), ...items.filter(isHost)];
  return [...ordered.filter((item) => !item.isPinned), ...ordered.filter((item) => item.isPinned)];
}
