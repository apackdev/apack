import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compileHelp } from '../../src/pack-build/help.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The help folder of a pack with one feature, `code`, and what compiles from it */
function fixture(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-help-'));
  dirs.push(root);
  const dir = path.join(root, 'docs/help');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const compile = () => compileHelp(root, 'docs/help', { id: 'test-pack', features: { code: {} } });
  return {
    dir,
    problems: () => compile().problems,
    articles: () => {
      const { articles, problems } = compile();
      expect(problems).toEqual([]);
      return articles;
    },
  };
}

describe('Markdown help compilation', () => {
  it('takes in nested articles, what they say of themselves, and the links between them', () => {
    const articles = fixture({
      'start.md':
        '---\nid: welcome\nfeatures: [code]\norder: 1\n---\n# Welcome\n\n[Next](nested/next.md)\n\n[More][next]\n[next]: nested/next.md',
      'nested/next.md': '# Next\nDetails',
    }).articles();
    expect(articles.find((a) => a.id === 'welcome')).toMatchObject({ title: 'Welcome', features: ['code'], order: 1 });
    expect(articles.find((a) => a.id === 'welcome')!.body).toContain('https://help.apack.invalid/test-pack/nested%2Fnext');
    expect(articles.find((a) => a.id === 'nested/next')!.body).toContain('Details');
  });
  it.each([
    ['an empty title', '#  \nBody text', 'has to begin with its title, as "# Getting started" is one'],
    ['no title', 'No title', 'has to begin with its title, as "# Getting started" is one'],
    ['an id with a space in it', '---\nid: my article\n---\n# A', 'has an `id` that is none, as getting-started is one'],
    ['a feature every object has', '---\nfeatures: [toString]\n---\n# A', 'has `features` that are no list of features of the pack'],
    ['a feature the pack has not', '---\nfeatures: [missing]\n---\n# A', 'has `features` that are no list of features of the pack'],
    ['an order that is a word', '---\norder: later\n---\n# A', 'has an `order` that is no number'],
    ['a link to no article', '# A\n[Missing](missing.md)', 'links to missing.md, which is no article of the pack'],
  ])('says of %s in which file it is', (_label, text, problem) => {
    expect(fixture({ 'a.md': text }).problems()).toEqual([`docs/help/a.md ${problem}`]);
  });
  it('names what is wrong with every article, and nothing twice', () => {
    const { dir, problems } = fixture({
      'a.md': '---\nid: same\n---\n# A\n[Unread](unread.md)',
      'b.md': '---\nid: same\n---\nNo title',
      'unread.md': '---\nid: [\n---\n# Unread',
    });
    // Which leads out of the folder
    fs.symlinkSync(os.tmpdir(), path.join(dir, 'escape'));
    expect(problems()).toEqual([
      'docs/help/b.md has to begin with its title, as "# Getting started" is one',
      "docs/help/escape is a symbolic link, which isn't followed",
      expect.stringMatching(/^docs\/help\/unread\.md: invalid frontmatter: /),
      'docs/help/b.md has the id "same", and so has docs/help/a.md',
    ]);
  });
  it('preserves fenced examples instead of resolving their example links', () => {
    expect(fixture({ 'a.md': '# A\n```md\n[Example](missing.md)\n```' }).articles()[0].body).toContain('[Example](missing.md)');
  });
  it('keeps inline and indented code examples literal, including links to nonexistent example files', () => {
    expect(fixture({ 'a.md': '# A\n\n`[Example](missing.md)`\n\n    [Example](missing.md)' }).articles()[0].body).toContain(
      '[Example](missing.md)',
    );
  });
  it('resolves real Markdown links with angle brackets and titles', () => {
    const articles = fixture({
      'a.md': '# A\n\n[**Next**](<next.md> "Read next")\n\n[Reference][next]\n\n[next]: <next.md> "Read next"',
      'next.md': '# Next\nDetails',
    }).articles();
    const body = articles.find((a) => a.id === 'a')!.body;
    expect(body.match(/https:\/\/help\.apack\.invalid\/test-pack\/next/g)).toHaveLength(2);
    expect(body).toContain('**Next**');
    expect(body).toContain('Read next');
  });
  it('uses the plain heading text as the title, removing Markdown formatting and closing heading markers', () => {
    expect(fixture({ 'a.md': '# A **formatted** `title` #\nDetails' }).articles()[0]).toMatchObject({
      title: 'A formatted title',
      body: 'Details',
    });
  });
});
