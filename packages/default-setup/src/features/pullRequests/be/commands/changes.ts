// What a pull request, or a branch that has none yet, changes: the files, one file's two sides, and what to propose of a
// new one. Git answers all of it, from the repository and what is fetched into it.
import type { GitStatusFile } from '@apackdev/git';
import type { CommandScope } from '@apackdev/sdk/framework';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import type { GitDiff, GitFailure } from '#features/sourceControl/be/types.ts';
import { comparisonOf, compareAgain, type ComparisonAsk } from '../comparisons.ts';
import type { GitHubApiFailure } from '../github-api.ts';
import { onCheckout, refusedBy, type PullRequestScope } from '../on-github.ts';
import type { PRFileDiffWhere } from '../types.ts';

/** The files that differ. Both sides are fetched for it, and one of the files is then read from what was */
export async function readBranchDiff(
  { directory, ...ask }: { directory: string } & ComparisonAsk,
  { refuse }: PullRequestScope,
): Promise<GitStatusFile[]> {
  return onCheckout(directory, refuse, async (repository) => {
    const { original, head } = await compareAgain(repository, ask);
    return repository.readBranchDiff(original, head);
  });
}

/**
 * One file of a comparison, its two sides, which an editor draws the change from. The original is the file where the
 * head left the base, so what the base changed since is not shown as undone. With `fetchMissing`, content a partial
 * clone was not given is fetched, where it is otherwise refused as `content-missing`: it is fetched when the user asks
 */
export async function readFileDiff(
  { directory, fetchMissing, ...where }: { directory: string; fetchMissing?: boolean } & PRFileDiffWhere,
  { refuse }: CommandScope<{ 'content-missing': PRFileDiffWhere; github: { reason: GitHubApiFailure }; git: GitFailure }>,
): Promise<GitDiff> {
  const { path, originalPath = path, baseBranch, headBranch } = where;
  try {
    return await withRepository(directory, async (repository) => {
      const isImage = repository.isImageFile(path);
      const sideAt = (commit: string, name: string) =>
        isImage ? repository.getFileContentFromBranchAsDataUrl(name, commit) : repository.readFileContentFromBranch(name, commit);
      const read = async (): Promise<GitDiff> => {
        const { original, head } = await comparisonOf(repository, where);
        // A side that is missing reads as empty, which is right for a file one branch does not have and wrong
        // for a branch that is not there: that is an error, said as one
        if (!(await repository.commitsExist(original, head))) {
          throw new Error(`Couldn't compare the branches: ${baseBranch} or ${headBranch ?? 'HEAD'} isn't in this repository`);
        }
        const [originalContent, modifiedContent] = await Promise.all([sideAt(original, originalPath), sideAt(head, path)]);
        return { path, staged: false, originalContent, modifiedContent, isImage };
      };
      return fetchMissing ? repository.fetchingMissing(read) : read();
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== 'content-missing') throw refusedBy(refuse, error);
    throw refuse('content-missing', `This clone doesn't have the version of ${path} that is needed here`, where);
  }
}

/** The branch a new pull request is most likely against */
export async function suggestBase({ directory }: { directory: string }, { refuse }: PullRequestScope): Promise<string> {
  return onCheckout(directory, refuse, (repository) => repository.getPRBaseBranch());
}

/** A title and a body for a new pull request, from the branch's commits: empty where they cannot be read */
export async function suggestText({ directory }: { directory: string }): Promise<{ title: string; body: string }> {
  try {
    return await withRepository(directory, async (repository) => {
      const [base, branch] = await Promise.all([repository.getPRBaseBranch(), repository.readCurrentBranch()]);
      return textFrom(branch, await repository.readCommitsBetween(base));
    });
  } catch {
    return { title: '', body: '' };
  }
}

/** One commit's own words, or the branch's name and a list of its commits */
function textFrom(branch: string, commits: { subject: string; body: string }[]): { title: string; body: string } {
  if (commits.length === 0) return { title: '', body: '' };
  if (commits.length === 1) return { title: commits[0]!.subject, body: commits[0]!.body };
  return { title: inWords(branch), body: commits.map(({ subject }) => `- ${subject}`).join('\n') };
}

/** A branch's name as a title: without what kind of branch it is, its words apart and the first with a capital */
function inWords(branch: string): string {
  return branch
    .replace(/^(feature|fix|bugfix|hotfix|chore|refactor|docs|test|ci|build|perf|style|revert|release|AS|as)[/_]/i, '')
    .replace(/[-_/]/g, ' ')
    .replace(/^\w/, (first) => first.toUpperCase())
    .trim();
}
