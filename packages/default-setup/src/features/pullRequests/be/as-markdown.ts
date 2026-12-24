// A pull request as one text with all that was said of it: for an agent to read, or for a thread to keep.
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import type { GitHubRepo } from './github-api.ts';
import { gitHubApiFor } from './on-github.ts';
import type { GhPRComment, GhPullRequest, GhReviewThread } from './types.ts';

interface NamedPullRequest {
  number: number;
  /** Where its address was given. A number alone is of the repository at hand */
  repo?: GitHubRepo;
}

/** The pull request that is meant by a number or an address: nothing where `text` is neither */
export function pullRequestNamed(text: string): NamedPullRequest | undefined {
  const [, owner, name, ofAddress] = /github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/.exec(text) ?? [];
  if (ofAddress) return { number: Number(ofAddress), repo: { owner, name } };
  const [, number] = /^#?(\d+)$/.exec(text.trim()) ?? [];
  return number ? { number: Number(number) } : undefined;
}

/**
 * The pull request `named`, or else that of the branch that is checked out in `folder`, which is the folder's real path.
 * Without a `text` that branch has none
 */
export const pullRequestAsMarkdown = (
  folder: string,
  named?: NamedPullRequest,
): Promise<{ number: number; title: string; text: string } | { branch: string; text?: undefined }> =>
  withRepository(folder, async (repository) => {
    const github = await gitHubApiFor(repository, named?.repo);
    const branch = named ? '' : await repository.readCurrentBranch();
    const number = named?.number ?? (await github.findPRForBranch(branch))?.number;
    if (number === undefined) return { branch };
    const [pullRequest, threads] = await Promise.all([github.getPRDetails(number), github.getReviewThreads(number)]);
    return { number, title: pullRequest.title, text: asMarkdown(pullRequest, pullRequest.comments, threads) };
  });

const STANDING: Record<GhPullRequest['state'], string> = { OPEN: 'Open', CLOSED: 'Closed', MERGED: 'Merged' };

const saidBy = ({ author, createdAt }: Pick<GhPRComment, 'author' | 'createdAt'>) => `@${author.login} — ${createdAt.slice(0, 10)}`;

function asMarkdown(
  { number, title, headRefName, baseRefName, author, state, isDraft, url, body }: GhPullRequest,
  comments: readonly GhPRComment[],
  threads: readonly GhReviewThread[],
): string {
  return [
    `# PR #${number}: ${title}`,
    `**Branch:** ${headRefName} → ${baseRefName} | **Author:** @${author.login} | **Status:** ${STANDING[state]}${isDraft ? ' (draft)' : ''}`,
    `**URL:** ${url}`,
    '',
    ...(body.trim() ? ['## Description', body.trim(), ''] : []),
    ...(comments.length > 0 ? [`## Comments (${comments.length})`] : []),
    ...comments.flatMap((comment) => [`### ${saidBy(comment)}`, comment.body, '']),
    ...(threads.length > 0 ? [`## Review comments (${threads.length})`] : []),
    ...threads.flatMap(linesOfThread),
  ].join('\n');
}

/** Where a review thread is, the lines it is about, and what was said: the answers as quotes below the first of them */
function linesOfThread({ path, startLine, line, isResolved, diffHunk, comments: [first, ...answers] }: GhReviewThread): string[] {
  const lines = line ? `:${startLine ? `${startLine}-` : ''}${line}` : '';
  return [
    `### ${path}${lines} (${isResolved ? 'resolved' : 'unresolved'})`,
    ...(diffHunk ? ['', '```diff', diffHunk, '```', ''] : []),
    ...(first ? [`**${saidBy(first)}**`, first.body, ''] : []),
    ...answers.flatMap((answer) => [`**${saidBy(answer)}**`, ...answer.body.split('\n')].map((said) => `> ${said}`).concat('')),
  ];
}
