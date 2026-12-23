import type { CatalogData, DeclaredPacks, DslDefinitions } from './catalog-types.ts';
import type { DeclarationData, DslCatalogEntry, DslDeclaration, NativePackDeclaration } from '@apackdev/sdk/framework';

type Built = Pick<CatalogData<NativePackDeclaration>, 'dslDefinitions'>;

/** The definitions the packs were built with */
export function dslDefinitions({ native, packs }: Pick<DeclaredPacks, 'native' | 'packs'>): DslDefinitions {
  const built: [packId: string, pack: Built][] = [
    ...native.map((pack): [string, Built] => [pack.id, pack]),
    ...packs.map(({ snapshot }): [string, Built] => [snapshot.manifest.id, snapshot]),
  ];
  return Object.fromEntries(built.flatMap(([packId, pack]) => (pack.dslDefinitions ? [[packId, pack.dslDefinitions]] : [])));
}

/** Built type text and authoring metadata are data; discovery never imports DSL or runtime modules. */
export function dslCatalogEntries(snapshot: DeclaredPacks, definitions: DslDefinitions): readonly DslCatalogEntry[] {
  const collect = (
    packId: string,
    declarations: Readonly<Record<string, DeclarationData<DslDeclaration>>> | undefined,
    origin: DslCatalogEntry['origin'],
    identity: Pick<DslCatalogEntry, 'enabled' | 'declarationRevision' | 'buildRevision'> = {},
  ) => {
    const built = Object.hasOwn(definitions, packId) ? definitions[packId] : undefined;
    return Object.entries(declarations ?? {}).map(([type, declaration]) =>
      Object.freeze({
        type,
        packId,
        origin,
        declaration,
        ...(built && Object.hasOwn(built, type) && { definitions: built[type] }),
        ...identity,
      }),
    );
  };
  return Object.freeze([
    ...snapshot.native.flatMap((pack) => collect(pack.id, pack.dsl, 'native', { enabled: true })),
    ...snapshot.packs.flatMap((pack) =>
      collect(pack.snapshot.manifest.id, pack.snapshot.manifest.extensions?.dsl, 'installed', {
        enabled: pack.enabled,
        declarationRevision: pack.snapshot.declarationRevision,
        ...(pack.buildRevision !== undefined && { buildRevision: pack.buildRevision }),
      }),
    ),
    ...snapshot.sourcePacks.flatMap((pack) =>
      collect(pack.manifest.id, pack.manifest.extensions?.dsl, 'source', { declarationRevision: pack.declarationRevision }),
    ),
  ]);
}
