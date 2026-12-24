// What is compared with what: a pull request's head with its base, or the branch that is checked out with the one it
// would be merged into. The files that differ are held by its key, so that no answer stands in another's place.
import type { Read } from '@apackdev/state';
import type { GhPullRequest, PRFileDiffWhere } from '#features/pullRequests/be/types.ts';

export interface Comparison {
  key: string;
  input: Omit<PRFileDiffWhere, 'path'>;
}

/** That of a pull request, by the commit its head is at: one that moved is another, as is another fork's branch of the same name */
export const comparisonOf = ({ number, baseRefName, headRefName, headRefOid }: Read<GhPullRequest>): Comparison => ({
  key: `${baseRefName}...${headRefOid}`,
  input: { baseBranch: baseRefName, headBranch: headRefName, prNumber: number },
});

/** That of the branch checked out, where it has no pull request */
export const comparisonWith = (baseBranch: string): Comparison => ({ key: `${baseBranch}...`, input: { baseBranch } });
