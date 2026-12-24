import { fePacks } from '@/runtime/packs';
import { windowCatalog } from '@/runtime/catalog';

/**
 * What a pack's frontend was registered as, while that is the build of it that is installed. A pane draws nothing of a pack
 * that was turned off, removed or replaced since, and can't try again what failed in it.
 */
export function currentFrontendIdentity(packId: string) {
  const identity = fePacks.frontendIdentity(packId);
  const owner = windowCatalog.packs().find(({ manifest }) => manifest.id === packId);
  if (!identity || !owner?.enabled || owner.build !== identity.build) return undefined;
  // What comes with the window is drawn without a connection too, which has no build of its own
  return owner.build === undefined || windowCatalog.status() === 'ready' ? identity : undefined;
}
