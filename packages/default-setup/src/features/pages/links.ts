// The links a page's text makes to other pages, as the editor writes them: `[Its title](apack-ref://page/Document-…)`.
import { parseReferenceHref } from '@apackdev/sdk/framework';
import type { PageId } from './entities.ts';

/** What a reference to a page is called, beside those to threads, files and the rest */
export const PAGE_REFERENCE = 'page';

// Code first, so a link written in it is taken with it as the plain text it is. A label may hold escaped brackets
const CODE_OR_REFERENCE =
  /```[\s\S]*?(?:```|$)|(?<ticks>`+)(?!`)[^\n]*?(?<!`)\k<ticks>(?!`)|\[(?<label>(?:\\.|[^\]\\])*)\]\((?<href>apack-ref:\/\/[^)\s]+)\)/g;

/** A text with each link to a page replaced by what `write` answers */
function replaceLinks(content: string, write: (link: { id: PageId; label: string; whole: string }) => string): string {
  return content.replace(CODE_OR_REFERENCE, (whole, ...rest) => {
    const { label, href } = rest.at(-1) as { label?: string; href?: string };
    const target = href === undefined ? undefined : parseReferenceHref(href);
    if (target?.type !== PAGE_REFERENCE || !target.id.startsWith('Document-')) return whole;
    return write({ id: target.id as PageId, label: label ?? '', whole });
  });
}

/** The pages a text links to, each once, in the order they come */
export function linksIn(content: string): PageId[] {
  const ids = new Set<PageId>();
  replaceLinks(content, ({ id, whole }) => {
    ids.add(id);
    return whole;
  });
  return [...ids];
}

/** A text whose links to some pages are plain words again, as when those pages are gone for good */
export const withoutLinksTo = (content: string, ids: ReadonlySet<string>): string =>
  replaceLinks(content, ({ id, label, whole }) => (ids.has(id) ? label : whole));
