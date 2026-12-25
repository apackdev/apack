// A page as a markdown file and back: its text, after a front matter of what else it is. The one form for a page that a
// pack ships, an export, an import and a file in a folder on disk.
import { parse, stringify } from 'yaml';
import { PAGE_TYPES, type Document, type PageId, type PageType } from './entities.ts';

/** What of a page its file holds */
export interface FiledPage extends Pick<Document, 'title' | 'content' | 'tags' | 'favorite' | 'hideCompleted'> {
  id?: PageId;
  type?: PageType;
  icon?: string;
  completed?: boolean;
  description?: string;
  path?: string;
  /** Its place among the pages beside it */
  order?: number;
}

const FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)?/;

/** A file taken apart: `head` is its front matter as it is written, up to the text, and `values` what that says */
export interface SplitFile {
  head: string;
  body: string;
  values: Readonly<Record<string, unknown>>;
  /** Why the front matter can't be read. It is still the head */
  problem?: string;
}

/**
 * Text between two lines of dashes at the start is a front matter unless it is only words, which are part of the text. A
 * byte order mark is never part of it.
 */
export function splitFrontMatter(text: string): SplitFile {
  const mark = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const plain: SplitFile = { head: mark, body: text.slice(mark.length), values: {} };
  const [head, yaml] = FRONT_MATTER.exec(text) ?? [];
  if (head === undefined) return plain;
  const body = text.slice(head.length);
  try {
    const values: unknown = parse(yaml ?? '');
    if (values === null) return { head, body, values: {} };
    if (typeof values !== 'object' || Array.isArray(values)) return plain;
    return { head, body, values: values as Record<string, unknown> };
  } catch (error) {
    return { head, body, values: {}, problem: `couldn't read the front matter: ${(error as Error).message.split('\n')[0]}` };
  }
}

/** Writes a page's file. What a page usually isn't, the front matter doesn't mention */
export function writePageFile(page: FiledPage): string {
  const front = {
    id: page.id,
    title: page.title,
    type: page.type,
    icon: page.icon,
    description: page.description,
    tags: page.tags.length > 0 ? page.tags : undefined,
    favorite: page.favorite || undefined,
    completed: page.completed,
    hideCompleted: page.hideCompleted || undefined,
    path: page.path,
    order: page.order,
  };
  const text = page.content && `\n${page.content}\n`;
  return `---\n${stringify(front, { lineWidth: 0 })}---\n${text}`;
}

/** A page as its file has it */
export interface ReadPage {
  page: FiledPage;
  /** What of it the file says. The rest is how a page usually is, or taken from the file's name */
  says: (keyof FiledPage)[];
  /** Why the front matter can't be read */
  problem?: string;
}

/**
 * Reads a page out of its file, or out of any markdown file: `name` is its title when it gives none. What it says that
 * a page doesn't have is left out, and a front matter that can't be read stays in the text, where it can be put right.
 */
export function readPageFile(text: string, name: string): ReadPage {
  const { body, values, problem } = splitFrontMatter(text);
  const { id, type, completed, order } = values;
  const page: FiledPage = {
    ...(typeof id === 'string' && id.startsWith('Document-') && { id: id as PageId }),
    title: words(values.title) ?? name,
    content: (problem ? text.replace(/^\uFEFF/, '') : body).replace(/\r\n?/g, '\n').replace(/\n$/, ''),
    ...(PAGE_TYPES.includes(type as PageType) && { type: type as PageType }),
    ...optionalWords('icon', values.icon),
    ...optionalWords('description', values.description),
    tags: tagsOf(values.tags),
    favorite: values.favorite === true,
    ...(typeof completed === 'boolean' && { completed }),
    hideCompleted: values.hideCompleted === true,
    ...optionalWords('path', values.path),
    ...(typeof order === 'number' && Number.isFinite(order) && { order }),
  };
  const says = (Object.keys(page) as (keyof FiledPage)[]).filter((field) => field === 'content' || (values[field] ?? null) !== null);
  return { page, says, ...(problem && { problem }) };
}

const words = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() || undefined : undefined;

const optionalWords = <K extends string>(key: K, value: unknown) => {
  const said = words(value);
  return (said === undefined ? {} : { [key]: said }) as { [P in K]?: string };
};

/** `[a, b]`, or as other apps write them too: `a, b` and `#a` */
function tagsOf(value: unknown): string[] {
  const listed = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(listed.flatMap((tag) => words(tag)?.replace(/^#/, '') || []))];
}

// The address of a picture in markdown: `![what it shows](address)`, or between angle brackets when it has spaces
const PICTURE = /(!\[(?:\\.|[^\]\\])*\]\()(<[^>\n]*>|[^)\s]+)/g;

/** A text with each picture's address replaced by what `write` answers, which leaves one as it is by answering nothing */
export const replacePictures = (content: string, write: (address: string) => string | undefined): string =>
  content.replace(PICTURE, (whole, before: string, address: string) => {
    const replaced = write(address.replace(/^<(.*)>$/, '$1'));
    return replaced === undefined ? whole : before + (/[\s()]/.test(replaced) ? `<${replaced}>` : replaced);
  });

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** The most bytes of a title in a name. A disk takes 255 of them, with what tells two names apart and the extension */
const MOST_NAME_BYTES = 120;

/** A name for a page's file: its title, without what a disk doesn't take in a name */
export function fileNameOf(title: string): string {
  const said = title
    .normalize('NFC')
    // oxlint-disable-next-line no-control-regex -- a title may hold any character, and a name may not hold these
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ');
  // `stream` leaves out a last character that was cut in two
  const cut = new TextDecoder().decode(new TextEncoder().encode(said).subarray(0, MOST_NAME_BYTES), { stream: true });
  const name = cut.replace(/^[. ]+|[. ]+$/g, '');
  if (!name) return 'Untitled';
  return RESERVED.test(name) ? `${name} page` : name;
}
