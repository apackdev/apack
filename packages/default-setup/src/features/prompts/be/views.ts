// The prompts feature's views: the list a window shows and the prompt it has open, each run again after every commit
// that changes it and sent to that window alone. A window's surface holds which page and which prompt; the rows are
// these.
import { promptQueries } from './repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';

export const promptViews = {
  /** The first `limit` prompts in `categories` (every category when it's empty), or all of them without a limit */
  list: ({ limit, categories }: { limit: number | null; categories: readonly string[] }) => promptQueries.list(limit, categories),
  /** One prompt, or `null` for one that doesn't exist or is in the trash */
  byId: ({ id }: { id: IdOf }) => promptQueries.byId(id) ?? null,
};
