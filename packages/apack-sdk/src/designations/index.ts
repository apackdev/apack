// Roles packs designate a feature for (`designation` in its `feature.ts`), resolved in the registered packs:
// getDesignated gives the ref of the feature playing a role in this process: its system on the
// backend, its surface in the renderer. Both run under `<packId>/<featureId>`, so the two answers are the
// same string for a feature that has both, and a feature with no system still resolves to the id it would
// run under. It throws when no registered pack declares the role.
//
// A designation is a role, not a name: it need not equal the feature's id, and a pack may name one feature
// `inbox` and have it play `notes`.
import { _boundPackExtensions } from '../runtime/packs-view.ts';
import type { FeatureRef } from '../ids/refs.ts';

/** Role → the ref of the feature that plays it */
export type Designations = Record<string, FeatureRef>;

export function getDesignated(role: string): FeatureRef {
  const id = _boundPackExtensions().designation(role);
  if (!id) throw new Error(`No feature designated for "${role}". Ensure a pack declares this designation.`);
  return id;
}

export function hasDesignation(role: string): boolean {
  return _boundPackExtensions().designation(role) !== undefined;
}
