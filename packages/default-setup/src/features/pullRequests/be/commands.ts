// What can be asked of a repository's pull requests, and of the app's sign-in to GitHub. Each about a checkout names its
// folder, and refuses what GitHub refused as `github`, with the reason the panel acts on (`GitHubApiFailure`), and what git
// could not do as `git`.
import { readAccount, signIn, signOut } from './commands/account.ts';
import { readBranchDiff, readFileDiff, suggestBase, suggestText } from './commands/changes.ts';
import {
  addComment,
  deleteComment,
  deleteReviewComment,
  editComment,
  editReviewComment,
  readComments,
  readThreads,
  replyToThread,
  resolveThread,
} from './commands/discussion.ts';
import {
  checkAccess,
  checkout,
  close,
  create,
  deleteBranch,
  findForBranch,
  list,
  merge,
  readDetails,
  setDraft,
  update,
} from './commands/pull-requests.ts';

export const pullRequestCommands = {
  readAccount: readAccount,
  signIn: signIn,
  signOut: signOut,

  checkAccess: checkAccess,
  list: list,
  findForBranch: findForBranch,
  readDetails: readDetails,
  create: create,
  update: update,
  setDraft: setDraft,
  merge: merge,
  close: close,
  deleteBranch: deleteBranch,
  checkout: checkout,

  readBranchDiff: readBranchDiff,
  readFileDiff: readFileDiff,
  suggestBase: suggestBase,
  suggestText: suggestText,

  readComments: readComments,
  addComment: addComment,
  editComment: editComment,
  deleteComment: deleteComment,
  readThreads: readThreads,
  replyToThread: replyToThread,
  resolveThread: resolveThread,
  editReviewComment: editReviewComment,
  deleteReviewComment: deleteReviewComment,
};
