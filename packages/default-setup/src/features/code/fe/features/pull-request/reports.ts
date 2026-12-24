// What the parts of the pull requests' state report to the whole (`state.ts`), which holds what all of them show: why
// GitHub, or git, did not do what was asked of it last.
import type { GitHubApiFailure } from '#features/pullRequests/be/github-api.ts';
import type { GitFailure } from '#features/sourceControl/be/types.ts';

/** Why something was refused: by GitHub with its reason, or by git with what its engine says of it */
export type Refusal = { kind: string; message: string; reason?: GitHubApiFailure } & Partial<GitFailure>;

export type PartReport =
  | { type: 'GITHUB_FAILED'; failure: Refusal }
  /** Something else was asked since */
  | { type: 'GITHUB_FAILURE_OVER' };

/** Says why GitHub did not do what a part asked of it */
export function failed({ failure }: { failure: Refusal }, { report }: { report(event: PartReport): void }): void {
  report({ type: 'GITHUB_FAILED', failure });
}
