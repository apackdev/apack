// Keeps the pages a pack ships in step with the pack, until the user makes them theirs, and gives them back as shipped.
import type { CommandScope } from '@apackdev/sdk/define';
import { getShippedDocuments } from '@apackdev/sdk/framework';
import { createLogger, reportError } from '@apackdev/sdk/logger';
import { create, query, transact, update, upsert } from '#generated/ears.ts';
import { packPagesOf, type PageId } from './entities.ts';
import type { FiledPage } from './codec.ts';
import type { FolderPage } from './folder.ts';
import { putAsFiled } from './places.ts';
import { hashOf, shippedChanges, type ShippedText } from './shipped.ts';
import { readPages } from './transfer.ts';
import { destroy, takeOut } from './trash.ts';

const logger = createLogger('pages');

const SHIPPED = ['title', 'content', 'type', 'icon', 'description', 'tags'] as const satisfies (keyof ShippedText)[];

const writtenOf = (pack: string): Map<PageId, string> => {
  const { written = {} } = query.ids(packPagesOf(pack)).pickOne(['written']) ?? {};
  return new Map(Object.entries(written)) as Map<PageId, string>;
};
const noteWritten = (pack: string, written: ReadonlyMap<PageId, string>): void =>
  void upsert('PackPages', { id: packPagesOf(pack), written: Object.fromEntries(written) });

const asShipped = ({ title, content, type, icon, description, tags }: FiledPage) => ({
  title,
  content,
  type: type ?? null,
  icon: icon ?? null,
  description: description ?? null,
  tags,
});

/** The pages in the folder that a pack ships them in */
async function shippedIn(directory: string, pack: string): Promise<FolderPage[]> {
  const { pages, problems } = await readPages(directory, pack);
  for (const problem of problems) logger.warn(`A page of ${pack} isn't read as it was meant: ${problem}`);
  return pages;
}

/** Makes the pages of every pack that runs what they ship now. One whose pages can't be read keeps those it has */
export async function followPacks(signal: AbortSignal): Promise<void> {
  for (const [pack, directory] of getShippedDocuments()) {
    try {
      const shipped = directory === undefined ? [] : await shippedIn(directory, pack);
      // Packs changed while it was read, so all of them are read again
      if (signal.aborted) return;
      transact(() => applyShipped(pack, shipped));
    } catch (error) {
      reportError({ error, source: 'pages', title: `Couldn't load the pages of the pack “${pack}”` });
    }
  }
}

export const packPageCommands = {
  /** Gives a page back the text its pack ships it with */
  resetShipped: async ({ id }: { id: PageId }, { refuse }: CommandScope<'not-found'>): Promise<void> => {
    const [pack, directory] = [...getShippedDocuments()].find(([pack]) => writtenOf(pack).has(id)) ?? [];
    const page = pack && directory && (await shippedIn(directory, pack)).find((page) => page.id === id);
    if (!pack || !page) throw refuse('not-found', 'The pack no longer includes this page');
    transact(() => resetShipped(pack, page));
  },

  /** Brings back every page of a pack that was deleted */
  restoreShipped: async ({ pack }: { pack: string }, { refuse }: CommandScope<'not-found'>): Promise<void> => {
    const directory = getShippedDocuments().get(pack);
    if (directory === undefined) throw refuse('not-found', 'This pack has no pages');
    const shipped = await shippedIn(directory, pack);
    transact(() => restoreShipped(pack, shipped));
  },
};

/** Makes a pack's pages what it ships now, but for those the user changed or deleted */
export function applyShipped(pack: string, shipped: readonly FolderPage[]): void {
  const written = writtenOf(pack);
  if (shipped.length === 0 && written.size === 0) return;
  const ids = new Set([...shipped.map(({ id }) => id), ...written.keys()]);
  const pages = new Map(
    query.withTrashed
      .ids([...ids])
      .pick(SHIPPED)
      .map((page) => [page.id, page]),
  );
  const changes = shippedChanges(shipped, written, pages);
  for (const { id, page } of changes.create) {
    const { order: _order, ...fields } = page;
    create('Document', { ...fields, id });
  }
  for (const { id, page } of changes.update) update(id, asShipped(page));
  if (changes.remove.length > 0) destroy(new Set(changes.remove));
  putAsFiled(shipped, { position: 'inside' }, { withStanding: false });
  noteWritten(pack, changes.written);
}

/** Gives a page back what it was shipped with. From then on it follows the pack again */
export function resetShipped(pack: string, { id, page }: FolderPage): void {
  update(id, asShipped(page));
  noteWritten(pack, writtenOf(pack).set(id, hashOf(page)));
}

/** Brings back the pages of a pack that the user deleted. Those in the trash come back as they are */
export function restoreShipped(pack: string, shipped: readonly FolderPage[]): void {
  const ids = shipped.map(({ id }) => id);
  takeOut(query.trashed.ids(ids).ids());
  const there = new Set(query.ids(ids).ids());
  const written = [...writtenOf(pack)].filter(([id]) => there.has(id));
  noteWritten(pack, new Map(written));
  applyShipped(pack, shipped);
}
