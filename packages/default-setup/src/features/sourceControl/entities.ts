import { bool, entity, optional, text, type RowOf } from '@apackdev/sdk/define';

/** A repository that the user lets have Git and the agents run what its own files name */
export const TrustedRepository = entity(
  {
    /** Where its git state really lives, which its linked worktrees share. A folder that is in no repository is its own */
    path: text(),
    /** What Git would run there couldn't be read as an agent's user said so. The agents go by it alone, until they have seen that */
    gitUnseen: optional(bool()),
  },
  { indexed: ['path'] },
);
export type TrustedRepository = RowOf<typeof TrustedRepository>;
