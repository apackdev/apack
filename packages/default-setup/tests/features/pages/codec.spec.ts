// A page to a markdown file and back.
import { describe, expect, it } from 'vitest';
import type { PageId } from '#features/pages/entities.ts';
import { fileNameOf, readPageFile, replacePictures, splitFrontMatter, writePageFile, type FiledPage } from '#features/pages/codec.ts';

const plain: FiledPage = { title: 'Plans', content: 'One\n\nTwo', tags: [], favorite: false, hideCompleted: false };

describe('a page and its file', () => {
  it('writes only what is not usual', () => {
    expect(writePageFile(plain)).toBe('---\ntitle: Plans\n---\n\nOne\n\nTwo\n');
    expect(writePageFile({ ...plain, content: '' })).toBe('---\ntitle: Plans\n---\n');
  });

  it('reads back everything it wrote', () => {
    const pages: FiledPage[] = [
      plain,
      {
        id: 'Document-a1' as PageId,
        title: 'yes: "quoted" #1 — a title that is so long that a line of it would be folded by whoever writes lines of eighty characters',
        content: '---\nnot: front matter\n---\n\ntext',
        type: 'tasklist',
        icon: '👋',
        tags: ['a, b', '2026', 'true'],
        favorite: true,
        completed: false,
        hideCompleted: true,
        description: 'Line one\nline two',
        path: '/Users/me/My files',
        order: 3,
      },
      { ...plain, title: '2026', content: '\n\n  indented, after two empty lines\n\n', type: 'command', completed: true },
      { ...plain, content: '---' },
      { ...plain, content: '\n' },
    ];
    for (const page of pages) expect(readPageFile(writePageFile(page), 'file').page).toEqual(page);
  });
});

describe('a file from elsewhere', () => {
  it('without a front matter is its text, under the name of the file', () => {
    expect(readPageFile('# Notes\r\n\r\nOne\r\n', '2026-10-11').page).toEqual({ ...plain, title: '2026-10-11', content: '# Notes\n\nOne' });
  });

  it('gives what a page has too, however another app writes it', () => {
    const file = [
      '---',
      'title: Trip   # to the coast',
      'tags: "#travel, plans, travel"',
      'type: post',
      'id: 17',
      'date: 2026-10-11',
      'completed: soon',
      'icon:',
      '---',
      'Text',
    ].join('\n');
    expect(readPageFile(file, 'file')).toEqual({
      page: { ...plain, title: 'Trip', tags: ['travel', 'plans'], content: 'Text' },
      says: ['title', 'content', 'tags'],
    });
  });

  it('starting with a line across keeps it', () => {
    const text = '---\nJust words\n---\nMore';
    expect(readPageFile(text, 'file').page.content).toBe(text);
  });

  it('has no byte order mark in its text', () => {
    for (const text of ['Text', '---\nJust words\n---\nText', '---\ntitle: [one\n---\nText']) {
      expect(readPageFile(`\uFEFF${text}`, 'file').page.content).toBe(text);
    }
  });

  it('whose front matter is broken keeps it in the text, and says so', () => {
    const text = '---\ntitle: [one\n---\nText';
    const { page, problem } = readPageFile(text, 'file');
    expect(page).toMatchObject({ title: 'file', content: text });
    expect(problem).toContain("couldn't read the front matter");
  });
});

it('takes a file apart without changing a character of it', () => {
  for (const text of [
    '---\ntitle: A # comment\nother: [1,  2]\n---\n\nText\n',
    '\uFEFF---\r\ntitle: A\r\n---\r\n\r\nText\r\n',
    '---\n---\nText',
    '---\ntitle: [broken\n---\nText',
    '---\nwords\n---\nText',
    '\uFEFF---\nwords\n---\nText',
    '--- \nText',
    '\uFEFFText',
    'Text',
    '',
  ]) {
    const { head, body } = splitFrontMatter(text);
    expect(head + body).toBe(text);
    expect(body).not.toContain('\uFEFF');
  }
  expect(splitFrontMatter('---\n---\nText')).toMatchObject({ head: '---\n---\n', body: 'Text' });
  expect(splitFrontMatter('---\na: 1\n---\n\nText').head).toBe('---\na: 1\n---\n\n');
});

it('replaces the addresses of pictures, and of nothing else', () => {
  const text = '![A \\] b](media://x/1.png?w=50) ![](<my pictures/2.png> "Two") [link](media/3.png) ![kept](https://example.com/4.png)';
  const seen: string[] = [];
  const replaced = replacePictures(text, (address) => {
    seen.push(address);
    return address.startsWith('https:') ? undefined : address === 'my pictures/2.png' ? 'two' : 'a (new) place/1.png';
  });
  expect(seen).toEqual(['media://x/1.png?w=50', 'my pictures/2.png', 'https://example.com/4.png']);
  expect(replaced).toBe('![A \\] b](<a (new) place/1.png>) ![](two "Two") [link](media/3.png) ![kept](https://example.com/4.png)');
});

it('names a file after its page, in a way every disk takes', () => {
  expect(fileNameOf('Plans for 2026')).toBe('Plans for 2026');
  expect(fileNameOf('  A/B: "what?"\n ')).toBe('A B what');
  expect(fileNameOf('Привет, мир')).toBe('Привет, мир');
  expect(fileNameOf('...')).toBe('Untitled');
  expect(fileNameOf('')).toBe('Untitled');
  expect(fileNameOf('Con')).toBe('Con page');
  expect(fileNameOf('x'.repeat(300))).toBe('x'.repeat(120));
  expect(fileNameOf(`x${'🌊'.repeat(300)}`), 'no part of a character').toBe(`x${'🌊'.repeat(29)}`);
});
