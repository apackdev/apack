// A page made or changed, as the flows hear of it.
import type { ChangesOf } from '@apackdev/sdk/define';
import { afterCommit } from '@apackdev/sdk/ears';
import { emitFlowEvent, tell } from '#generated/events.ts';
import { query, update } from '#generated/ears.ts';
import type { Document, PageId } from './entities.ts';
import { titleOf } from './tree.ts';

/** Tells the flows of a page, as it is now. Not of one that is gone */
export function tellOf(event: 'page.created' | 'page.changed', pageId: PageId): void {
  const page = query.ids(pageId).pickOne(['title']);
  if (page) emitFlowEvent(event, { pageId, title: titleOf(page) });
}

/** Changes a page that is there, and tells the flows of each tag it didn't have */
export function changePage(pageId: PageId, changes: ChangesOf<typeof Document>): void {
  const before = query.ids(pageId).pickOne(['tags'])!;
  update(pageId, changes);
  const { title, tags } = query.ids(pageId).pickOne(['title', 'tags'])!;
  for (const tag of tags) if (!before.tags.includes(tag)) emitFlowEvent('page.tagged', { pageId, title: titleOf({ title }), tag });
}

/**
 * Says that the user changed a page. The flows hear of it once the page was left alone for a while (`system.ts`), since a
 * text is saved as it is typed. What a script changes they aren't told of: the run that did it is over by then, and a flow
 * that writes to the page it started on would start itself again
 */
export const userChanged = (id: PageId): void => afterCommit(() => tell('pages', { type: 'USER_CHANGED', id }));
