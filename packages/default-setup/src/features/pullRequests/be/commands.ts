// What can be asked of a repository's pull requests, and of the app's sign-in to GitHub. Each about a checkout names its
// folder, and refuses what GitHub refused as `github`, with the reason the panel acts on (`GitHubApiFailure`), and what git
// could not do as `git`.
import type { FeatureCommands } from '@apackdev/sdk/framework';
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
  readAccount: { run: readAccount },
  signIn: { run: signIn },
  signOut: { run: signOut },

  checkAccess: { run: checkAccess },
  list: { run: list },
  findForBranch: { run: findForBranch },
  readDetails: { run: readDetails },
  create: { run: create },
  update: { run: update },
  setDraft: { run: setDraft },
  merge: { run: merge },
  close: { run: close },
  deleteBranch: { run: deleteBranch },
  checkout: { run: checkout },

  readBranchDiff: { run: readBranchDiff },
  readFileDiff: { run: readFileDiff },
  suggestBase: { run: suggestBase },
  suggestText: { run: suggestText },

  readComments: { run: readComments },
  addComment: { run: addComment },
  editComment: { run: editComment },
  deleteComment: { run: deleteComment },
  readThreads: { run: readThreads },
  replyToThread: { run: replyToThread },
  resolveThread: { run: resolveThread },
  editReviewComment: { run: editReviewComment },
  deleteReviewComment: { run: deleteReviewComment },
} satisfies FeatureCommands;
