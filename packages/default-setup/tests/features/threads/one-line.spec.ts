import { expect, it } from 'vitest';
import { asTyped, inOneLine, markedInOneLine, shortened } from '#features/threads/one-line.ts';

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
])('says %j as it was typed', (written, typed) => {
  expect(asTyped(written)).toBe(typed);
});

it('marks in the line what is marked in the message, but what the line leaves out', () => {
  const message = '\nBread:  [Rye \\[bread\\]](apack-ref://page/Document-bread)\n\n&nbsp;\n\n1\\. &lt;bread \\_bread';
  const marks = [...message.matchAll(/_?bread/gi)].map(({ 0: found, index }) => [index, index + found.length] as const);
  expect(marks).toHaveLength(5);
  const line = markedInOneLine({ text: message, marks });
  expect(line.text).toBe('Bread: Rye [bread] 1. <bread _bread');
  expect(line.marks.map(([from, to]) => line.text.slice(from, to))).toEqual(['Bread', 'bread', 'bread', '_bread']);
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
