// The notes feature's views, each run again after every commit that changes it and sent to the window that asked. The
// tree reads no note's text, so typing in a note re-runs only the views showing that note; the surface edits its copy
// of the tree and of the open note at once and holds their results behind its unanswered writes (`fe/state.ts`).
import { noteQueries } from './repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';

export const noteViews = {
  /** Every note as the tree shows it */
  tree: () => noteQueries.summaries(),
  /** One note with its text, or `null` for one that doesn't exist or is in the trash */
  note: ({ id }: { id: IdOf }) => noteQueries.byIdDTO(id) ?? null,
  /** What the welcome page lists: the `limit` notes seen last, and the favourites */
  recent: ({ limit }: { limit: number }) => noteQueries.recent(limit),
  /** The notes whose title holds `text` */
  search: ({ text }: { text: string }) => noteQueries.search(text),
  /** The notes in the trash */
  trash: () => noteQueries.trashedSummaries(),
};
