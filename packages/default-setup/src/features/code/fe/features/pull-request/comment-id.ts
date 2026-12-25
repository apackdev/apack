import type { Read } from '@apackdev/state';
import type { GhPRComment } from '#features/pullRequests/be/types.ts';

/**
 * The number GitHub knows a comment by, which its address ends with. One that was just written has no address yet, and
 * so nothing to be changed or deleted by
 */
export function getCommentDatabaseId({ url }: Read<Pick<GhPRComment, 'url'>>): number | null {
  const match = /issuecomment-(\d+)/.exec(url);
  return match ? Number(match[1]) : null;
}
