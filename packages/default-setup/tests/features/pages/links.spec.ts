// The links between pages, read out of their text and taken out of it.
import { describe, expect, it } from 'vitest';
import { formatReferenceHref } from '@apackdev/sdk/framework';
import { PAGE_REFERENCE } from '#features/pages/entities.ts';
import { aroundReferences, linksIn, referencesIn, withoutLinksTo } from '#features/pages/links.ts';

const link = (label: string, id: string, type = PAGE_REFERENCE) => `[${label}](${formatReferenceHref({ type, id })})`;

describe('the pages a text links to', () => {
  it('are found once each, in order, whatever their titles and ids hold', () => {
    const text = [
      `See ${link('Plans', 'Document-b')} and ${link('A \\[draft\\]', 'Document-a/(1) %')}.`,
      `- ${link('Plans again', 'Document-b')}`,
      `${link('One', 'Document-c')}${link('Two', 'Document-d')}`,
    ].join('\n');
    expect(linksIn(text)).toEqual(['Document-b', 'Document-a/(1) %', 'Document-c', 'Document-d']);
  });

  it('are neither other things a text refers to nor what is written wrong', () => {
    expect(
      linksIn(
        [
          link('A thread', 'Thread-1', 'thread'),
          link('Not a page', 'Thread-1'),
          '[Bad](apack-ref://page/Document-%ZZ)',
          '[Web](https://example.com/apack-ref://page/Document-a)',
          'apack-ref://page/Document-a',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('are not what code shows', () => {
    const shown = link('Example', 'Document-example');
    const text = ['```md', shown, '```', `Write \`${shown}\` or \`\`${shown} \` \`\`.`, link('Real', 'Document-real'), '```', shown].join(
      '\n',
    );
    expect(linksIn(text)).toEqual(['Document-real']);
  });
});

it('names what a text refers to, pages and other things, each once and as its reader sees it', () => {
  const text = `${link('A \\[draft\\]', 'Document-a')} ${link('Talk', 'Thread-1', 'thread')} ${link('Again', 'Document-a')} \`${link('x', 'Document-x')}\``;
  expect(referencesIn(text)).toEqual([
    { type: PAGE_REFERENCE, id: 'Document-a', label: 'A [draft]' },
    { type: 'thread', id: 'Thread-1', label: 'Talk' },
  ]);
});

it('says what stands around the words of its references, for where none can be followed', () => {
  const code = `\`${link('x', 'Document-x')}\``;
  const text = `Read ${link('A \\[draft\\]', 'Document-a')} and ${link('Talk', 'Thread-1', 'thread')}, not ${code}`;
  const words = aroundReferences(text).reduceRight((left, { from, to }) => left.slice(0, from) + left.slice(to), text);
  expect(words).toBe(`Read A \\[draft\\] and Talk, not ${code}`);
});

it('leaves the words of a link to a page that is gone, and every other link', () => {
  const kept = link('Kept', 'Document-kept');
  const text = `${link('Old \\[plan\\]', 'Document-gone')}, ${kept}, \`${link('x', 'Document-gone')}\``;
  expect(withoutLinksTo(text, new Set(['Document-gone']))).toBe(`Old \\[plan\\], ${kept}, \`${link('x', 'Document-gone')}\``);
  expect(withoutLinksTo(text, new Set(['Document-other']))).toBe(text);
});
