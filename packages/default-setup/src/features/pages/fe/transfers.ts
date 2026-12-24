// Pages written into a folder and read from one, and how each is told. The page asks for the folder in a dialog of its
// own, and the settings in the panel that every feature has for this.
import { formatCount } from '@apackdev/ui/format';
import type { TransferResult } from '@apackdev/ui/components/TransferEnd';
import type { useFeature } from '#generated/fe.ts';
import type { PageId } from '../entities.ts';
import type { PagePlace } from '../tree.ts';

type Run = ReturnType<typeof useFeature<'pages'>>['run'];

export const EXPORT_HELP = 'Saves each page as a Markdown file, along with its images, in a new folder inside the one you choose.';
export const IMPORT_HELP =
  'Each Markdown or text file becomes a page, and each folder becomes a page with subpages. Pages you exported earlier are updated to match their files.';

const counted = (pages: number, pictures: number): string =>
  pictures > 0 ? `${formatCount(pages, 'page')} and ${formatCount(pictures, 'image')}` : formatCount(pages, 'page');

/** Writes some pages with those under them, or every page */
export async function exportInto(run: Run, into: string, ids?: PageId[]): Promise<TransferResult> {
  const written = await run.exportPages({ ids, into });
  if (!written.ok) return { failed: written.failure.message };
  const { directory, pages, pictures, problems } = written.value;
  return { done: `Exported ${counted(pages, pictures)}`, path: directory, problems };
}

export async function importFrom(run: Run, from: string, at: Partial<PagePlace> = {}): Promise<TransferResult> {
  const read = await run.importPages({ from, ...at });
  if (!read.ok) return { failed: read.failure.message };
  const { added, changed, same, pictures, problems } = read.value;
  const said = [
    added > 0 && `${counted(added, pictures)} added`,
    changed > 0 && `${formatCount(changed, 'page')} updated`,
    same > 0 && `${formatCount(same, 'page')} unchanged`,
  ];
  return { done: said.filter(Boolean).join(', ') || 'No pages found in this folder', problems };
}
