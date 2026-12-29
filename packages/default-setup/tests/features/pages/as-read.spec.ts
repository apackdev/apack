// What a reader sees of a markdown text, which the searches of the pages and of the threads show.
import { describe, expect, it } from 'vitest';
import { lineAsRead, linesOf, messageAsRead, type Marked } from '#features/pages/as-read.ts';

/** A text with every `word` of it marked */
const marking = (text: string, word: string): Marked => ({
  text,
  marks: [...text.matchAll(new RegExp(word, 'g'))].map(({ index }) => [index, index + word.length]),
});
/** With `«»` around what is marked */
const shown = ({ text, marks }: Marked) =>
  marks.toReversed().reduce((left, [from, to]) => `${left.slice(0, from)}«${left.slice(from, to)}»${left.slice(to)}`, text);

describe('a message as it is read', () => {
  it.each([
    ['bold, italic and struck out', 'It is **4.13 m**, _not_ *so* ~~4.24~~ m', 'It is 4.13 m, not so 4.24 m'],
    ['one in another', '**all *of* it**, ***both*** and __*all*__', 'all of it, both and all'],
    ['signs that mean what they are', '5 * 3 is 2 ** 3, a*b, ~5 m in ~/tides, **so', '5 * 3 is 2 ** 3, a*b, ~5 m in ~/tides, **so'],
    ['names with lines in them', 'snake_case_name, _private and __dirname', 'snake_case_name, _private and __dirname'],
    ['code', 'Run `a * b`, `__init__` and ``one ` two``', 'Run a * b, __init__ and one ` two'],
    ['what is typed as it is', 'snake\\_case, \\*so\\* and 1 &lt; 2 &amp; 3', 'snake_case, *so* and 1 < 2 & 3'],
    ['links and pictures', 'See [the *plan*](https://a.example/x_y "Plan") and ![a cat](cat.png)', 'See the plan and a cat'],
    ['a picture that is a link, and an address with brackets', '[![built](b.svg)](https://a.example/x_(y)) now', 'built now'],
    ['an address', 'At <https://a.example/x_y_z> now', 'At https://a.example/x_y_z now'],
    ['what looks like a tag, which a message shows', 'a Promise<string> and <b>', 'a Promise<string> and <b>'],
    ['headings, lists, tasks and quotes', '## Done\n\n- one\n  1. two\n- [x] three\n> four', 'Done one two three four'],
    ['a block of code', 'So:\n```ts\nconst a = b * c;\n\n  # not_a_heading\n```\n**now**', 'So: const a = b * c; # not_a_heading now'],
    ['a block that is never closed', 'So:\n~~~\n**a**\n```', 'So: **a** ```'],
    ['a table and a line between', '| a | b |\n|---|:-:|\n| 1 | 2 |\n\n---\nend', '| a | b | | 1 | 2 | end'],
    ['nothing', ' \n&nbsp;\n', ''],
  ])('has %s as a reader sees it, in one line', (_what, markdown, read) => {
    expect(messageAsRead({ text: markdown, marks: [] }).text).toBe(read);
  });

  it('has marked what is marked in the text, but for what a reader does not see', () => {
    const text = '\n**tide** of [the *tide*](https://tide.example)\n\n```tide\ntide()\n```\n1\\. &lt;tide \\_tide';
    expect(shown(messageAsRead(marking(text, 'tide')))).toBe('«tide» of the «tide» «tide»() 1. <«tide» _«tide»');
  });
});

it('reads a line of a page the same way, without the tags that are drawn there', () => {
  const text = 'Two\n```\n<b>**code**</b>\n```\n2 \\* 3 is <b>**six**</b>, a < b';
  const lines = [...linesOf(text)].map((line) => shown(lineAsRead(marking(text, 'six'), line)));
  expect(lines).toEqual(['Two', '<b>**code**</b>', '2 * 3 is «six», a < b']);
});
