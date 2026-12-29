// The line a search shows of a page's text.
import { describe, expect, it } from 'vitest';
import type { Mark } from '@apackdev/sdk/define';
import type { Marked } from '#features/pages/as-read.ts';
import { beginningOf, excerptOf } from '#features/pages/excerpt.ts';

/** Every place `word` is in a text, as the search says them */
const marksOf = (markdown: string, word: string): Mark[] =>
  [...markdown.matchAll(new RegExp(word, 'g'))].map(({ index }) => [index, index + word.length]);
/** An excerpt with `«»` around its marks */
const shown = (excerpt: Marked | undefined) =>
  excerpt?.marks
    .toReversed()
    .reduce((text, [from, to]) => `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`, excerpt.text);

describe('an excerpt', () => {
  it.each([
    ['one\ntwo words here\nthree', 'words', 'two «words» here'],
    ['## A **bold** _word_ and `code`', 'word', 'A bold «word» and code'],
    ['- [x] done with it', 'done', '«done» with it'],
    ['> 1. quoted words', 'words', '1. quoted «words»'],
    ['2) second item', 'item', 'second «item»'],
    ['snake_case_name and *it*', 'case', 'snake_«case»_name and it'],
    ['see [the *plan*](https://example.com/plan "plan") now', 'plan', 'see the «plan» now'],
    ['![a cat](media://Document-1/cat.png?w=50) sleeps', 'cat', 'a «cat» sleeps'],
    ['2 \\* 3 is <b>six</b>, a < b', 'six', '2 * 3 is «six», a < b'],
    ['word, and word again', 'word', '«word», and «word» again'],
  ])('of %j marks %j as a reader sees it', (markdown, word, expected) => {
    expect(shown(excerptOf(markdown, marksOf(markdown, word)))).toBe(expected);
  });

  it('is the first line where a reader sees the word, and none when that is nowhere', () => {
    const markdown = 'a [link](https://example.com/plan)\nand the plan\nand plan';
    expect(shown(excerptOf(markdown, marksOf(markdown, 'plan')))).toBe('and the «plan»');
    expect(excerptOf('a [link](https://example.com/plan)', marksOf('a [link](https://example.com/plan)', 'plan'))).toBeUndefined();
  });

  it('is a line of code as it is written, and never the one that says what language a block is in', () => {
    const markdown = 'So:\n\n```python\ndef python(**names): return __all__\n```\npython';
    expect(shown(excerptOf(markdown, marksOf(markdown, 'python')))).toBe('def «python»(**names): return __all__');
  });

  it('of a long line is the part around the word, between whole words', () => {
    const markdown = `${'before '.repeat(60)}HERE ${'after '.repeat(60)}`;
    const excerpt = excerptOf(markdown, marksOf(markdown, 'HERE'));
    expect(shown(excerpt)).toMatch(/^…(before )+«HERE»( after)+…$/);
    expect(excerpt!.text.length).toBeLessThan(200);
    const unbroken = excerptOf('x'.repeat(500), [[0, 500]])!;
    expect([unbroken.text.length, unbroken.marks]).toEqual([181, [[0, 180]]]);
  });
});

describe('the beginning of a text', () => {
  it('is its first line that says something', () => {
    expect(beginningOf('\n\n  \n# Plans\nmore')).toEqual({ text: 'Plans', marks: [] });
    expect(beginningOf('')).toEqual({ text: '', marks: [] });
  });
});
