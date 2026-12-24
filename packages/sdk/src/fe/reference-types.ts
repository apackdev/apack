// Links from text to what they are about: the kinds there are, and what can be linked to
import type { Component, Ref } from 'vue';
import type { ReferenceSvgElement } from '../define/feature.ts';

export {
  getReferenceTypeDeclaration,
  getReferenceCategoryDeclarations,
  getReferenceTypeBinding,
  getReferenceCategoryBinding,
  onReferenceBindingsChanged,
  onReferenceDeclarationsChanged,
} from './pack-parts.ts';
export { formatReferenceHref, parseReferenceHref, type ReferenceTarget } from '../framework/reference-link.ts';

/** Defines how a reference appears in the UI. */
export interface ReferenceTypeConfig {
  category: string;
  icon: Component;
  svgElements: readonly ReferenceSvgElement[];
}

export interface ReferenceItem {
  id: string;
  shortCode: string;
  label: string;
  type: string;
}

/** What one feature's frontend has for the references it declares */
export interface ReferenceBindings {
  types: Record<string, ReferenceTypeConfig>;
  categories: Record<
    string,
    {
      label: string;
      icon: Component;
      useItems(): Readonly<Ref<ReferenceItem[]>>;
    }
  >;
}
