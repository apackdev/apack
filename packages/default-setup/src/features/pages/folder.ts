// Pages as a folder of files, and back. A page is a markdown file, and one with pages under it is a folder that holds it
// as `index.md` beside them. An export, an import and what a pack ships are all such a folder.
import { createHash } from 'node:crypto';
import { looseSpelling } from '#features/code/be/utils/taken-name.ts';
import { fileNameOf, readPageFile, type FiledPage, type ReadPage } from './codec.ts';
import type { PageId } from './entities.ts';

/** A page with the ones under it, in their order */
export interface PageBranch {
  page: FiledPage;
  under: readonly PageBranch[];
}

/** A page with the path of its file in the folder, where names have `/` between them */
export interface PlacedFile {
  path: string;
  page: FiledPage;
}

/** The files of a folder of pages: their names are their titles, and each says its place among those beside it */
export function filesFor(branches: readonly PageBranch[], within = ''): PlacedFile[] {
  // What the page of the folder itself and its pictures are in
  const taken = new Set(['index', 'media']);
  return branches.flatMap(({ page, under }, index) => {
    const name = freeName(fileNameOf(page.title), taken);
    const placed = { ...page, order: index + 1 };
    if (under.length === 0) return [{ path: `${within}${name}.md`, page: placed }];
    return [{ path: `${within}${name}/index.md`, page: placed }, ...filesFor(under, `${within}${name}/`)];
  });
}

/** A name no other has yet, on a disk that takes `Plans` and `plans` for one too */
function freeName(name: string, taken: Set<string>): string {
  let free = name;
  for (let count = 2; taken.has(looseSpelling(free)); count++) free = `${name} ${count}`;
  taken.add(looseSpelling(free));
  return free;
}

/** A page read from a folder: which one it is, and the one it is under */
export interface FolderPage extends PlacedFile, Pick<ReadPage, 'says'> {
  id: PageId;
  parent?: PageId;
}

export interface ReadFolder {
  /** Each after the one it is under, and siblings in their order */
  pages: FolderPage[];
  /** What couldn't be read as it was meant, by file */
  problems: string[];
}

/** The page a file is when it doesn't say so itself: the same each time the file is read, for as long as it stays where it is */
export const pageAt = (place: string, path: string): PageId =>
  `Document-${createHash('sha256').update(`${place}/${path}`).digest('hex').slice(0, 24)}` as PageId;

const INDEX = /^index\.(?:md|markdown)$/i;
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

interface TextFile {
  path: string;
  text: string;
}

/**
 * The pages in a folder's files. A folder in it is a page even without an `index.md`; the folder itself is one only with
 * it. Other apps have a page beside the folder of those under it, which has its name. A page is the one its front matter
 * says, unless another file said so first, and otherwise goes by where its file is, for which `place` says where the
 * folder is.
 */
export function pagesIn(files: readonly TextFile[], place: string): ReadFolder {
  const problems: string[] = [];
  const named = new Set<PageId>();

  interface Read extends FolderPage {
    name: string;
    under: Read[];
  }
  const read = (path: string, name: string, text: string, under: Read[]): Read => {
    const { page, says, problem } = readPageFile(text, name);
    if (problem) problems.push(`${path}: ${problem}`);
    const id = page.id && !named.has(page.id) ? page.id : pageAt(place, path);
    named.add(id);
    return { id, path, name, page: { ...page, id }, says, under };
  };
  const indexOf = (directory: string, inIt: readonly TextFile[]) => inIt.find(({ path }) => INDEX.test(path.slice(directory.length)));
  /** What is in a directory, by its path up to and with the last `/`. `own` is the file of the page it is */
  const readDirectory = (directory: string, name: string, inIt: readonly TextFile[], own = indexOf(directory, inIt)): Read[] => {
    const nameHere = ({ path }: TextFile) => path.slice(directory.length).replace(/\.[^.]+$/, '');
    const { '': alone = [], ...folders } = Object.groupBy(
      inIt.filter((file) => file !== own),
      ({ path }) => /^[^/]+\//.exec(path.slice(directory.length))?.[0] ?? '',
    );
    const ofFolders = new Set<TextFile>();
    const inFolders = Object.entries(folders).flatMap(([further, found = []]) => {
      const folder = further.slice(0, -1);
      const its = indexOf(directory + further, found) ?? alone.find((file) => nameHere(file) === folder);
      if (its) ofFolders.add(its);
      return readDirectory(directory + further, folder, found, its);
    });
    const under = [
      ...inFolders,
      ...alone.filter((file) => !ofFolders.has(file)).map((file) => read(file.path, nameHere(file), file.text, [])),
    ].toSorted((a, b) => (a.page.order ?? Infinity) - (b.page.order ?? Infinity) || byName.compare(a.name, b.name));
    if (!own && !directory) return under;
    return [read(own?.path ?? `${directory}index.md`, name, own?.text ?? '', under)];
  };

  const inOrder = (pages: readonly Read[], parent?: PageId): FolderPage[] =>
    pages.flatMap(({ id, path, page, says, under }) => [{ id, path, page, says, ...(parent && { parent }) }, ...inOrder(under, id)]);
  return { pages: inOrder(readDirectory('', '', files)), problems };
}
