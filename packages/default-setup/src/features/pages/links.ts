// What a page's text refers to, as the editor writes it: `[Its title](apack-ref://page/Document-…)`.
import { parseReferenceHref, type ReferenceTarget } from '@apackdev/sdk/framework';
import { PAGE_REFERENCE, type PageId } from './entities.ts';

/** What a text names of the app's: a page, a thread, or something of another pack's */
export interface Reference extends ReferenceTarget {
  label: string;
}

// Code first, so a link written in it is taken with it as the plain text it is. A label may hold escaped brackets
const CODE_OR_REFERENCE =
  /```[\s\S]*?(?:```|$)|(?<ticks>`+)(?!`)[^\n]*?(?<!`)\k<ticks>(?!`)|\[(?<label>(?:\\.|[^\]\\])*)\]\((?<href>apack-ref:\/\/[^)\s]+)\)/g;

/** A text with each of its references replaced by what `write` answers. The label is as it stands there, escapes and all */
function replaceReferences(content: string, write: (reference: Reference, whole: string) => string): string {
  return content.replace(CODE_OR_REFERENCE, (whole, ...rest) => {
    const { label = '', href } = rest.at(-1) as { label?: string; href?: string };
    const target = href === undefined ? undefined : parseReferenceHref(href);
    return target ? write({ ...target, label }, whole) : whole;
  });
}

/** A label as its reader sees it */
const asRead = (label: string): string => label.replace(/\\(.)/g, '$1');

const isToPage = ({ type, id }: Reference) => type === PAGE_REFERENCE && id.startsWith('Document-');

/** What a text refers to, each once, in the order they come */
export function referencesIn(content: string): Reference[] {
  const found = new Map<string, Reference>();
  replaceReferences(content, (reference, whole) => {
    if (!found.has(reference.id)) found.set(reference.id, { ...reference, label: asRead(reference.label) });
    return whole;
  });
  return [...found.values()];
}

/**
 * What stands around the words of a text's references, for where none can be followed, as in the name of a thread: from
 * where to where the bracket before them is, and what comes after them with the address
 */
export const aroundReferences = (content: string): Array<{ from: number; to: number }> =>
  [...content.matchAll(CODE_OR_REFERENCE)].flatMap(({ 0: whole, index, groups }) => {
    const { label, href } = groups as { label?: string; href?: string };
    if (label === undefined || href === undefined || !parseReferenceHref(href)) return [];
    const words = index + 1;
    return [
      { from: index, to: words },
      { from: words + label.length, to: index + whole.length },
    ];
  });

/** The pages a text links to, each once, in the order they come */
export const linksIn = (content: string): PageId[] =>
  referencesIn(content)
    .filter(isToPage)
    .map(({ id }) => id as PageId);

/** A text whose links to some pages are plain words again, as when those pages are gone for good */
export const withoutLinksTo = (content: string, ids: ReadonlySet<string>): string =>
  replaceReferences(content, (reference, whole) => (isToPage(reference) && ids.has(reference.id) ? reference.label : whole));
