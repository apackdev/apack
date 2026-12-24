import { expect, it } from 'vitest';
import { inOneLine } from '#features/threads/one-line.ts';

it.each([
  ['Two lines\n\n&nbsp;\n\nand an empty one between', 'Two lines and an empty one between'],
  ['1\\. Read `a\\_b`\n2\\. Is 1 &lt; 2 \\&amp; so?', '1. Read `a_b` 2. Is 1 < 2 &amp; so?'],
  ['Look in C:\\\\work and in \\dir', 'Look in C:\\work and in \\dir'],
  ['Read [Bread \\[old\\]](apack-ref://page/Document-bread) first', 'Read Bread [old] first'],
  [' &nbsp; ', ''],
])('says %j as a label does', (written, said) => {
  expect(inOneLine(written)).toBe(said);
});
