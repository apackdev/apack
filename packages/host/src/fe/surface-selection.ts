// The surfaces the packs say they have, and which of them this window can draw. What a pack says is known as soon as the
// window is connected; the code of its surfaces comes after it, and goes with the build it is from.
import type { CatalogPack, SurfaceManifest } from '@apackdev/sdk/framework';
import type { Surface } from '@apackdev/sdk/fe';
import { HOST_PACK_ID, resolveName, type FeatureRef } from '@apackdev/sdk/define';
import type { LoadedPackEntry } from '../packs/layout-types.ts';
import type { SurfaceFrontendBinding } from './pack-store.ts';

/** A surface as its pack declares it, whether or not its code is loaded */
export interface DeclaredSurface {
  readonly featureRef: FeatureRef;
  readonly packId: string;
  readonly enabled: boolean;
  /** The build of the pack that is installed. The app's own pack has none */
  readonly build?: string;
  readonly declaration: SurfaceManifest;
  /** What its feature is for, in its pack's words */
  readonly description: string;
}

/** What the shell reads of the packs: the surfaces they declare, and which of them the backend runs */
export interface ShellSurfaceCatalog {
  status(): 'loading' | 'ready' | 'disconnected';
  surfaces(): readonly DeclaredSurface[];
  running(): readonly LoadedPackEntry[];
  subscribe(listener: () => void): () => void;
}

export const declaredSurfaces = (packs: readonly CatalogPack[]): DeclaredSurface[] =>
  packs.flatMap(({ manifest: { id: packId, features }, enabled, build }) =>
    Object.entries(features).flatMap(([id, { surface, description }]) =>
      surface ? [{ featureRef: resolveName(id, packId), packId, enabled, build, declaration: surface, description }] : [],
    ),
  );

export const findSurface = (catalog: ShellSurfaceCatalog, ref: string): DeclaredSurface | undefined =>
  catalog.surfaces().find(({ featureRef }) => featureRef === ref);

/** The one to open first, of those that packs say this of the first by its ref, so that it never depends on which loads first */
export const findDefaultSurface = (catalog: ShellSurfaceCatalog): DeclaredSurface | undefined =>
  catalog
    .surfaces()
    .filter(({ enabled, declaration }) => enabled && declaration.default)
    .sort((a, b) => a.featureRef.localeCompare(b.featureRef, 'en'))[0];

/**
 * The surface at `ref`, if this window can draw it. It can't with code of another build than the installed one, nor while it
 * doesn't know which that is
 */
export function getEligibleSurface(
  catalog: ShellSurfaceCatalog,
  bindings: ReadonlyMap<string, SurfaceFrontendBinding>,
  ref: string,
): Surface | undefined {
  const declared = findSurface(catalog, ref);
  const held = bindings.get(ref);
  if (!declared?.enabled || !held || declared.build !== held.build) return undefined;
  return declared.packId === HOST_PACK_ID || catalog.status() === 'ready' ? held.binding : undefined;
}

export type EntityDestination =
  | { status: 'declared'; destination: DeclaredSurface }
  | { status: 'disabled'; destinations: readonly DeclaredSurface[] }
  | { status: 'loading' | 'unavailable' | 'unclaimed' };

/** Which surface opens entities of a type. Of the packs that are on, one at most says it does (`packs/claims.ts`) */
export function findEntityDestination(catalog: ShellSurfaceCatalog, entity: string): EntityDestination {
  if (catalog.status() !== 'ready') return { status: catalog.status() === 'loading' ? 'loading' : 'unavailable' };
  const claims = catalog.surfaces().filter(({ declaration }) => declaration.opens?.includes(entity));
  const destination = claims.find(({ enabled }) => enabled);
  if (destination) return { status: 'declared', destination };
  return claims.length ? { status: 'disabled', destinations: claims } : { status: 'unclaimed' };
}
