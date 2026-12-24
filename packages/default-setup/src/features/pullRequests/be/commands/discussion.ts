// What is said of a pull request: its comments, and the threads of its reviews.
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { asShown, onGitHub, type PullRequestScope } from '../on-github.ts';
import type { GhPRComment, GhReviewThread } from '../types.ts';

const logger = createLogger('pr');

type InDirectory<Args = {}> = { directory: string } & Args;

/** The comments read again after a write, which the panel shows no error for, the write itself having landed: hence the log */
export async function readComments(
  { directory, number }: InDirectory<{ number: number }>,
  { refuse }: PullRequestScope,
): Promise<GhPRComment[]> {
  return onGitHub(directory, refuse, async (github) => {
    try {
      const comments = await github.getPRComments(number);
      for (const comment of comments) await asShown(github, comment);
      return comments;
    } catch (error) {
      logger.warn('The comments of a pull request could not be read again', { number, error: errorMessage(error) });
      throw error;
    }
  });
}

export async function addComment(
  { directory, number, body }: InDirectory<{ number: number; body: string }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.createPRComment(number, body));
}

export async function editComment(
  { directory, commentId, body }: InDirectory<{ commentId: number; body: string }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.editPRComment(commentId, body));
}

export async function deleteComment(
  { directory, commentId }: InDirectory<{ commentId: number }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.deletePRComment(commentId));
}

export async function readThreads(
  { directory, number }: InDirectory<{ number: number }>,
  { refuse }: PullRequestScope,
): Promise<GhReviewThread[]> {
  return onGitHub(directory, refuse, (github) => github.getReviewThreads(number));
}

export async function replyToThread(
  { directory, number, commentId, body }: InDirectory<{ number: number; commentId: number; body: string }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.replyToReviewThread(number, commentId, body));
}

/** Marks a thread resolved, or open again */
export async function resolveThread(
  { directory, threadId, isResolved }: InDirectory<{ threadId: string; isResolved: boolean }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) =>
    isResolved ? github.resolveReviewThread(threadId) : github.unresolveReviewThread(threadId),
  );
}

export async function editReviewComment(
  { directory, commentId, body }: InDirectory<{ commentId: number; body: string }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.editReviewComment(commentId, body));
}

export async function deleteReviewComment(
  { directory, commentId }: InDirectory<{ commentId: number }>,
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.deleteReviewComment(commentId));
}
