// Pages written into a folder and read from one, and how each is told. The page asks for the folder in a dialog of its
// own, and the settings in the panel that every feature has for this.
import { formatCount } from '@apackdev/ui/format';
import type { TransferResult } from '@apackdev/ui/components/TransferEnd';
import type { useFeature } from '#generated/fe.ts';
import type { PageId } from '../entities.ts';
import type { PagePlace } from '../tree.ts';

type Run = ReturnType<typeof useFeature<'pages'>>['run'];

export const EXPORT_HELP = 'They are written as Markdown files, with their pictures, into a new folder in the one you choose.';
export const IMPORT_HELP =
  'Each Markdown file in the folder becomes a page, and each folder in it a page with others under it. Pages that were exported from here are updated.';

const counted = (pages: number, pictures: number): string =>
  pictures > 0 ? `${formatCount(pages, 'page')} and ${formatCount(pictures, 'picture')}` : formatCount(pages, 'page');

/** Writes some pages with those under them, or every page */
export async function exportInto(run: Run, into: string, ids?: PageId[]): Promise<TransferResult> {
  const written = await run.exportPages({ ids, into });
  if (!written.ok) return { failed: written.failure.message };
  const { directory, pages, pictures, problems } = written.value;
  return { done: `${counted(pages, pictures)} written`, path: directory, problems };
}

export async function importFrom(run: Run, from: string, at: Partial<PagePlace> = {}): Promise<TransferResult> {
  const read = await run.importPages({ from, ...at });
  if (!read.ok) return { failed: read.failure.message };
  const { added, changed, same, pictures, problems } = read.value;
  const said = [
    added > 0 && `${counted(added, pictures)} added`,
    changed > 0 && `${formatCount(changed, 'page')} changed`,
    same > 0 && `${formatCount(same, 'page')} as before`,
  ];
  return { done: said.filter(Boolean).join(', ') || 'There are no pages in this folder', problems };
}
