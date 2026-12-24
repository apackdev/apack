// What packs add to a window: artifacts, message blocks, kinds of reference and languages of scripts. Each has two
// halves that come and go apart. What its pack says of it is there for as long as the pack is installed, so that what was saved
// with it can be named and drawn; its code, the binding, only while the frontend of a pack that is switched on is loaded.
import { computed, getCurrentScope, onScopeDispose, shallowRef, type ComputedRef } from 'vue';
import { featuresPart, oneOwnerEach, ownerOf, type CatalogPack, type Declared } from '../framework/pack-catalog.ts';
import type { PackManifest, ReferencesManifest } from '../framework/pack-manifest.ts';
import { boundFeHost, type FePackRegistryView } from '../runtime/fe-host.ts';

/** Code from the frontend of a pack */
export interface FrontendBinding<T> {
  readonly packId: string;
  /** The build of the pack it is from. The app's own pack has none */
  readonly build?: string;
  readonly binding: T;
}

type DeclaredBy<D> = (pack: CatalogPack) => ReadonlyArray<readonly [type: string, declaration: D]>;

/** One kind of what packs add, by names that all packs share */
function sharedPart<D, B>(declaredBy: DeclaredBy<D>, bindings: (packs: FePackRegistryView) => ReadonlyMap<string, FrontendBinding<B>>) {
  const declarations = (): readonly Declared<D>[] => oneOwnerEach(boundFeHost().catalog.packs(), declaredBy);
  const declaration = (type: string): Declared<D> | undefined => ownerOf(boundFeHost().catalog.packs(), declaredBy, type);
  return {
    declarations,
    declaration,
    /** None while the window has only the code of a build that has been replaced, or doesn't know which build is installed */
    binding(type: string): FrontendBinding<B> | undefined {
      const { catalog, packs } = boundFeHost();
      const held = bindings(packs).get(type);
      if (!held || catalog.status() !== 'ready' || declaration(type)?.packId !== held.packId) return undefined;
      const owner = catalog.packs().find(({ manifest }) => manifest.id === held.packId);
      return owner?.enabled && owner.build === held.build ? held : undefined;
    },
  };
}

/** What `read` answers, again after each change to what packs say or to whose code is loaded, until the calling scope is disposed */
function followParts<T>(name: string, read: () => T): ComputedRef<T> {
  if (!getCurrentScope()) throw new Error(`${name} runs in a component or an effect scope`);
  const { catalog, packs } = boundFeHost();
  const changes = shallowRef(0);
  const changed = () => {
    changes.value++;
  };
  onScopeDispose(catalog.subscribe(changed));
  onScopeDispose(packs.onChanged(changed));
  return computed(() => {
    void changes.value;
    return read();
  });
}

const artifacts = sharedPart(featuresPart('artifacts'), (packs) => packs.artifactBindings());
export const getArtifactBinding = artifacts.binding;
export const useArtifactDeclarations = () => followParts('useArtifactDeclarations', artifacts.declarations);

const blocks = sharedPart(featuresPart('blocks'), (packs) => packs.blockBindings());
export const getBlockBinding = blocks.binding;
export const useBlockDeclarations = () => followParts('useBlockDeclarations', blocks.declarations);

const referencesPart =
  <P extends keyof ReferencesManifest>(part: P): DeclaredBy<ReferencesManifest[P][string]> =>
  ({ manifest }) =>
    Object.values(manifest.features).flatMap(({ references }) =>
      Object.entries((references?.[part] ?? {}) as Readonly<Record<string, ReferencesManifest[P][string]>>),
    );

const referenceTypes = sharedPart(referencesPart('types'), (packs) => packs.referenceTypes());
export const getReferenceTypeDeclaration = (type: string) => referenceTypes.declaration(type)?.declaration;
export const getReferenceTypeBinding = referenceTypes.binding;

const referenceCategories = sharedPart(referencesPart('categories'), (packs) => packs.referenceCategories());
export const getReferenceCategoryDeclarations = referenceCategories.declarations;
/** Its `useItems` starts what the category lists, so call it in a scope that ends with the list */
export const getReferenceCategoryBinding = referenceCategories.binding;

/** Calls `listener` when what a pack says of its references may have changed, and `onReferenceBindingsChanged` when their code may */
export const onReferenceDeclarationsChanged = (listener: () => void): (() => void) => boundFeHost().catalog.subscribe(listener);
export const onReferenceBindingsChanged = (listener: () => void): (() => void) => boundFeHost().packs.onChanged(listener);

/** What a pack says of a language that scripts are written in, and the text of the types that its editor is given */
export type DslDeclaration = NonNullable<PackManifest['dsl']>[string] & { readonly definitions?: string };

/** The languages of script editors, those of packs that are switched off too, since what was saved is still to be read */
export const useDslDeclarations = () =>
  followParts('useDslDeclarations', () => {
    const { catalog } = boundFeHost();
    const definitions = catalog.dslDefinitions();
    return oneOwnerEach(catalog.packs(), ({ manifest: { id, dsl = {} } }) =>
      Object.entries(dsl).map(([type, language]): [string, DslDeclaration] => [
        type,
        { ...language, definitions: definitions[id]?.[type] },
      ]),
    );
  });
