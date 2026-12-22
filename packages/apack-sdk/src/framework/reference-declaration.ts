import type { SurfaceDeclaration } from './surface-declaration.ts';

/** SVG geometry available before a reference provider executes. */
export type ReferenceSvgElement =
  | readonly ['path', { readonly d: string }]
  | readonly ['rect', Readonly<Record<string, string>>]
  | readonly ['circle', Readonly<Record<string, string>>];

export interface ReferenceTypeDeclaration {
  category: string;
  icon: NonNullable<SurfaceDeclaration['icon']>;
  svgElements: readonly ReferenceSvgElement[];
}

export interface ReferenceCategoryDeclaration {
  label: string;
  icon: NonNullable<SurfaceDeclaration['icon']>;
  useItems: string;
}

/** Static identities and presentation, with explicit executable bindings. */
export interface ReferenceDeclarations {
  types: Record<string, ReferenceTypeDeclaration>;
  categories: Record<string, ReferenceCategoryDeclaration>;
}

/** @internal Module targets used by validation and source freshness. */
export function _referenceTargets(references: ReferenceDeclarations): [string, string][] {
  return [
    ...Object.entries(references.types).flatMap(([id, type]): [string, string][] =>
      typeof type.icon === 'object' ? [[`types.${id}.icon`, type.icon.entry]] : [],
    ),
    ...Object.entries(references.categories).flatMap(([id, category]): [string, string][] => [
      [`categories.${id}.useItems`, category.useItems],
      ...(typeof category.icon === 'object' ? [[`categories.${id}.icon`, category.icon.entry] as [string, string]] : []),
    ]),
  ];
}
