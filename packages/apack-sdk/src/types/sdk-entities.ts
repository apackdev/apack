// What the content applier finds a written item by, which every entity type is indexed on.
import type { RowRules } from '@elmdb/ears';

/**
 * The fields every entity type is indexed on, beside its own: `contentKey`, which the content applier finds a
 * written item by, on whatever type wrote it. A row holding no such field adds no index entry, so this costs a type
 * that never holds one nothing.
 */
export const SDK_INDEXES = ['contentKey'] as const;

/** @internal A type's row rules with the SDK's indexes added: what every engine the SDK or the app creates is given */
export function _withSdkIndexes(rules: RowRules | undefined): RowRules {
  return { required: [], ...rules, indexes: [...(rules?.indexes ?? []), ...SDK_INDEXES] };
}
