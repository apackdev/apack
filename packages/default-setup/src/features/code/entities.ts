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

/** The folder that Code is over, in every window the same, and was over last before the app starts: there is one row */
export const LastFolder = entity({ path: text() });
export type LastFolder = RowOf<typeof LastFolder>;
