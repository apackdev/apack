/** The rules a pack may let itself off, in `checks.allow`: how its code is best written. What the app relies on is no choice */
export const ALLOWABLE_PACK_CHECKS = ['cross-feature-imports', 'untyped-sends', 'raw-transport', 'backend-console'] as const;
export type AllowablePackCheck = (typeof ALLOWABLE_PACK_CHECKS)[number];

export interface PackChecks {
  readonly allow?: readonly AllowablePackCheck[];
}
