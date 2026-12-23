// Keeps the pages a pack ships in step with the pack, until the user makes them theirs, and gives them back as shipped.
import { create, query, update, upsert } from './doors.ts';
import { packPagesOf, type PageId } from './entities.ts';
import type { FiledPage } from './codec.ts';
import type { FolderPage } from './folder.ts';
import { putAsFiled } from './places.ts';
import { hashOf, shippedChanges, type ShippedText } from './shipped.ts';
import { destroy, takeOut } from './trash.ts';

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

/** Makes a pack's pages what it ships now, but for those the user changed or deleted */
export function applyShipped(pack: string, shipped: readonly FolderPage[]): void {
  const written = writtenOf(pack);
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
