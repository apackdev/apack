// How the answer to a command lists what an agent has.
import { expect, it } from 'vitest';
import { lineOf, listOf } from '#features/agents/be/lists.ts';

it('says what something is as it was written, in one line, and only how that begins where it is long', () => {
  expect(lineOf('/batch', 'Changes *all* of src/**/*.ts,\n\n  <one> at `a_time`')).toBe(
    '`/batch`: Changes \\*all\\* of src/\\*\\*/\\*.ts, \\<one\\> at \\`a\\_time\\`',
  );
  const line = lineOf('/long', 'word '.repeat(100));
  expect(line).toMatch(/^`\/long`: (word )+word…$/);
  expect(line.length).toBeLessThan(180);
  expect(lineOf('/bare', '')).toBe('`/bare`');
});

it('has a line for each, or says that there are none, and a note below', () => {
  expect(listOf(['`one`', '`two`'], 'None.')).toBe('- `one`\n- `two`');
  expect(listOf([], 'None.')).toBe('None.');
  expect(listOf(['`one`'], 'None.', 'And more.')).toBe('- `one`\n\nAnd more.');
});
