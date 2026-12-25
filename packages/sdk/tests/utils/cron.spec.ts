import { describe, it, expect } from 'vitest';
import { validateCronExpression } from '../../src/utils/cron.ts';

describe('validateCronExpression', () => {
  it('allows steps equal to 1-based field cardinality', () => {
    expect(validateCronExpression('0 0 */31 * *')).toBeNull();
    expect(validateCronExpression('0 0 * */12 *')).toBeNull();
  });

  it('rejects steps larger than field cardinality', () => {
    expect(validateCronExpression('0 0 */32 * *')).toBe('The step 32 is too large for the day of the month');
    expect(validateCronExpression('0 0 * */13 *')).toBe('The step 13 is too large for the month');
  });
});
