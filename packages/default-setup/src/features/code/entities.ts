import { entity, number, type RowOf, text } from '@apackdev/sdk/define';

/** A file that was opened, however often: a search puts those opened last first */
export const RecentFile = entity(
  {
    /** The whole path */
    path: text(),
    openedAt: number(),
  },
  {
    indexed: ['path', 'openedAt'],
  },
);
export type RecentFile = RowOf<typeof RecentFile>;
