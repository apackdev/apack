// The packs there are, as each says of itself: known before any of their code runs, and while they are switched off.
import { _boundBackendHost } from '../runtime/backend-port.ts';
import type { FeatureManifest, PackManifest } from './pack-manifest.ts';

export interface CatalogPack {
  readonly manifest: PackManifest;
  /** Switched on, as the app's own pack always is */
  readonly enabled: boolean;
  /** Which build of it is installed. The app's own pack has none */
  readonly build?: string;
}

/** What scripts in each language of the packs' `dsl` may name: its types as text, by pack and by language */
export type DslDefinitions = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A window's packs, as the backend tells them */
export interface PackCatalogView {
  /** `ready` while the backend is connected and has said which packs there are. What it said last stays readable */
  status(): 'loading' | 'ready' | 'disconnected';
  packs(): readonly CatalogPack[];
  /** None at first: they are megabytes that only an editor of scripts reads, so a window is sent them once this was called */
  dslDefinitions(): DslDefinitions;
  /** Tells of each change to what is answered here */
  subscribe(listener: () => void): () => void;
}

/** What one pack declares under a name that all packs share */
export interface Declared<T> {
  readonly type: string;
  readonly packId: string;
  readonly declaration: T;
}

/**
 * Each name once, with who declares it: the pack that is switched on, of which there is one at most (`claimProblems`,
 * `@apackdev/host`), or else the only one that does.
 */
export function oneOwnerEach<T>(
  packs: readonly CatalogPack[],
  declaredBy: (pack: CatalogPack) => ReadonlyArray<readonly [type: string, declaration: T]>,
): Declared<T>[] {
  const claims = packs.flatMap((pack) => declaredBy(pack).map(([type, declaration]) => ({ type, declaration, pack })));
  return [...Map.groupBy(claims, ({ type }) => type)].flatMap(([type, all]) => {
    const owner = all.find(({ pack }) => pack.enabled) ?? (all.length === 1 ? all[0] : undefined);
    return owner ? [{ type, packId: owner.pack.manifest.id, declaration: owner.declaration }] : [];
  });
}

/** Who declares one name, chosen as `oneOwnerEach` chooses */
export const ownerOf = <T>(
  packs: readonly CatalogPack[],
  declaredBy: (pack: CatalogPack) => ReadonlyArray<readonly [type: string, declaration: T]>,
  type: string,
): Declared<T> | undefined => oneOwnerEach(packs, (pack) => declaredBy(pack).filter(([name]) => name === type))[0];

type Part = 'artifacts' | 'blocks';
type PartOf<P extends Part> = NonNullable<FeatureManifest[P]>[string];

/** What the features of a pack declare of one part, for `oneOwnerEach` and `ownerOf` */
export const featuresPart =
  <P extends Part>(part: P) =>
  ({ manifest }: CatalogPack): Array<[string, PartOf<P>]> =>
    Object.values(manifest.features).flatMap((feature) => Object.entries((feature[part] ?? {}) as Readonly<Record<string, PartOf<P>>>));

/** Calls `listener` whenever a pack is installed, updated, removed or switched on or off, whether or not its code runs yet */
export function onPackCatalogChanged(listener: () => void): () => void {
  return _boundBackendHost().packs.onCatalogChanged(listener);
}
