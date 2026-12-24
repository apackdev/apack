// What a person writes and GitHub does not have yet, held for as long as the window is open: looking at something else, a
// panel drawn anew and a refusal lose none of it. The state it is sent through lets go of it once GitHub has it.
import type { Ref } from 'vue';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import { ref } from '#generated/ref.ts';

/** What a person wrote of a new pull request. What is left out is as it was suggested */
export interface NewPullRequest {
  title?: string;
  body?: string;
  base?: string;
}

export interface PullRequestEdit {
  title: string;
  body: string;
  base: string;
}

export interface CommentDrafts {
  newComment: string;
  /** What comments are being changed to, by the number GitHub knows each by */
  edits: Partial<Record<number, string>>;
  /** The same of a review's comments, which GitHub numbers by themselves */
  reviewEdits: Partial<Record<number, string>>;
  /** What is being answered, by the thread it is said in */
  replies: Partial<Record<string, string>>;
}

/** Of a pull request for a branch of the folder's */
export const newDraft = (directory: string, branch: string): Ref<NewPullRequest> =>
  useSurfaceDraft(ref('code'), `pr.create:${directory}:${branch}`, {});

/** Of a pull request as it is changed: `null` while it isn't */
export const editDraft = (url: string): Ref<PullRequestEdit | null> => useSurfaceDraft(ref('code'), `pr.edit:${url}`, null);

export const commentDrafts = (url: string): Ref<CommentDrafts> =>
  useSurfaceDraft(ref('code'), `pr.comments:${url}`, { newComment: '', edits: {}, reviewEdits: {}, replies: {} });
