import { entity, text, type RowOf } from '@apackdev/sdk/define';

/** A repository that the user lets have git run what its own configuration and hooks name */
export const TrustedRepository = entity(
  {
    /** Where its git state really lives, which its linked worktrees share */
    path: text(),
  },
  { indexed: ['path'] },
);
export type TrustedRepository = RowOf<typeof TrustedRepository>;
