import { entity, text, type RowOf } from '@apackdev/sdk/define';

/** A repository that the user lets have Git and the agents run what its own files name */
export const TrustedRepository = entity(
  {
    /** Where its git state really lives, which its linked worktrees share. A folder that is in no repository is its own */
    path: text(),
  },
  { indexed: ['path'] },
);
export type TrustedRepository = RowOf<typeof TrustedRepository>;
