import { expect, it } from 'vitest';
import { asTyped, inOneLine, shortened } from '#features/threads/one-line.ts';

it.each([
  ['Two lines\n\n&nbsp;\n\nand an empty one between\n', 'Two lines and an empty one between'],
  ['1\\. Read `a\\_b`\n2\\. Is 1 &lt; 2 \\&amp; so?', '1. Read `a_b` 2. Is 1 < 2 &amp; so?'],
  ['Look in C:\\\\work and in \\dir', 'Look in C:\\work and in \\dir'],
  ['Read [Bread \\[old\\]](apack-ref://page/Document-bread) first', 'Read Bread [old] first'],
  [' &nbsp; ', ''],
])('says %j as a label does', (written, said) => {
  expect(inOneLine(written)).toBe(said);
});

it.each([
  ['\\~/Projects/\\_drafts  \\[old\\]', '~/Projects/_drafts  [old]'],
  ['{ "less": "1 &lt; 2" }\n', '{ "less": "1 < 2" }\n'],
  ['C:\\\\work\\dir &amp; more', 'C:\\work\\dir &amp; more'],
  // Code has no sign of the editor's in it, and a backtick that begins none has one before it
  ['`\\.` and `` a`\\. `` \\`\\.\\` &lt; `&lt;`', '`\\.` and `` a`\\. `` `.` < `&lt;`'],
  ['\\*:\n\n````sh\n```\nrm \\*\n````\n\n\\*', '*:\n\n````sh\n```\nrm \\*\n````\n\n*'],
])('says %j as it was typed', (written, typed) => {
  expect(asTyped(written)).toBe(typed);
});

it.each([
  ['Which of them comes first, and why then?', 'Which of them comes first, and why then?'],
  ['ask Which name should come first? The shorter one', 'ask Which name should come first? The…'],
  ['Which of them is the one that comes now first?', 'Which of them is the one that comes now…'],
  ['Write the notes of all of the harbours, in three lines', 'Write the notes of all of the harbours…'],
  ['Read packages/default-setup/src/features/threads', 'Read packages/default-setup/src/feature…'],
  ['https://example.org/harbours/tides/202🌊-low', 'https://example.org/harbours/tides/202…'],
])('says %j in 40 characters', (text, cut) => {
  expect(shortened(text, 40)).toBe(cut);
});
