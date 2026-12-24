// What a check of a pack finds, and what it could not look at.

export interface PackDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  /** Where the pack's definition has what it is about: `features`, `memos`, `system`. Empty when that is the whole pack */
  readonly path: readonly string[];
  readonly message: string;
}

export interface SkippedPackCheck {
  readonly check: string;
  readonly reason: string;
}

export interface PackValidation {
  /** `incomplete` when nothing found is an error and something could not be looked at */
  readonly status: 'valid' | 'invalid' | 'incomplete';
  readonly diagnostics: readonly PackDiagnostic[];
  readonly skippedChecks: readonly SkippedPackCheck[];
}

export function packValidation(
  diagnostics: readonly PackDiagnostic[] = [],
  skippedChecks: readonly SkippedPackCheck[] = [],
): PackValidation {
  return {
    status: diagnostics.some(({ severity }) => severity === 'error') ? 'invalid' : skippedChecks.length > 0 ? 'incomplete' : 'valid',
    diagnostics,
    skippedChecks,
  };
}
