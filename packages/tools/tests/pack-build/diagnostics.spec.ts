import { expect, it } from 'vitest';
import { packValidation, type PackDiagnostic } from '../../src/pack-build/diagnostics.ts';

it('never calls a pack valid when something could not be looked at, and always invalid for an error', () => {
  const skipped = [{ check: 'state graphs', reason: 'There is no tsconfig.json' }];
  const warning: PackDiagnostic = { code: 'definition', severity: 'warning', path: ['features'], message: 'One is not listed' };
  expect(packValidation().status).toBe('valid');
  expect(packValidation([warning]).status).toBe('valid');
  expect(packValidation([warning], skipped)).toEqual({ status: 'incomplete', diagnostics: [warning], skippedChecks: skipped });
  expect(packValidation([{ ...warning, severity: 'error' }], skipped).status).toBe('invalid');
});
