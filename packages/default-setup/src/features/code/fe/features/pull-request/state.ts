// The pull request of the branch that is checked out, or another picked from the list: what it changes, what it says, and
// what is done with it. What is said about it is a state beside this one (`discussion.ts`), as is the list (`list.ts`).
import { given, type Read } from '@apackdev/state';
import type { BranchCheckout, GitStatusFile } from '@apackdev/git';
import { confirm, notify } from '@apackdev/sdk/fe';
import type { GitHubApiFailure } from '#features/pullRequests/be/github-api.ts';
import type { GhPRComment, GhPullRequest, PRDetails } from '#features/pullRequests/be/types.ts';
import { ask } from '#generated/events.ts';
import { state } from '#generated/fe.ts';
import type { PanelType } from '../../inbox.ts';
import type { PullRequestFile } from '../../tabs/diff.ts';
import { folderOf, inFolder, type OverFolder } from '../../utils/in-folder.ts';
import { endOf, taking } from '../../utils/taking.ts';
import { comparisonOf, comparisonWith, type Comparison } from './comparison.ts';
import { discussionState } from './discussion.ts';
import { editDraft, newDraft, type PullRequestEdit } from './drafts.ts';
import { prListState } from './list.ts';
import type { PartReport, Refusal } from './reports.ts';

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export type PullRequestReport =
  | { type: 'PR_OPEN_DIFF'; of: PullRequestFile }
  /** `path` is as git names it, from the top of the checkout the folder `checkoutOf` is in */
  | { type: 'PR_OPEN_FILE'; path: string; checkoutOf: string }
  | { type: 'PR_SELECT_PANEL'; panel: PanelType };

interface OpenData {
  directory: string;
  /** Whether GitHub lets the app at the repository's pull requests, or why not: `null` until it has said */
  access: 'ok' | { reason: GitHubApiFailure; message: string } | null;
  /** That of the branch that is checked out: `null` where it has none, `undefined` while that isn't known */
  branchPR: GhPullRequest | null | undefined;
  /** What the branch would be merged into, where it has none: empty until that is known */
  baseBranch: string;
  /** The files each comparison came to, by its key, and whether the repository has changed since */
  compared: Record<string, { files: GitStatusFile[]; isStale: boolean }>;
  /** Why GitHub, or git, did not do what was asked of it last */
  failure: Refusal | null;
}

interface SelectedData {
  pr: GhPullRequest;
  /** It was picked from the list, and isn't left for the branch's own */
  isPicked: boolean;
  /** What is read beside what a list says of one: `null` until it was. Its comments are the discussion's from then on */
  details: { comments: GhPRComment[]; readAt: number } | null;
}

/** What a new pull request is made with */
interface NewAsked {
  title: string;
  body: string;
  base?: string;
  isDraft: boolean;
  /** The branch it is made of, by which what a person wrote of it is kept */
  branch: string;
}

type PullRequestShape = {
  data: { isPanelShown: boolean; commentTab: 'discussion' | 'reviews' };
  reports: PullRequestReport;
  internal: { type: 'BRANCH_READ'; pr: GhPullRequest | null } | { type: 'DETAILS_READ'; details: PRDetails };
  states: {
    closed: {};
    open: {
      data: OpenData;
      starts: { list: typeof prListState };
      calls: {
        access: 'single';
        branchPR: 'single';
        pick: { readonly single: { number: number } };
        compare: { readonly each: Comparison['input'] };
      };
      states: {
        /** What the branch has isn't known: it is being asked, it could not be, or nobody looks */
        unknown: {};
        /** The branch has none, and is compared with the one it would be merged into */
        none: { calls: { base: 'single' } };
        create: {
          /** What the branch's commits suggest that it says */
          data: { suggested: { title: string; body: string } | null };
          loads: { suggested: 'single' };
          calls: { create: { readonly single: NewAsked } };
        };
        selected: {
          data: SelectedData;
          starts: { discussion: typeof discussionState };
          calls: {
            refresh: 'single';
            update: { readonly single: { edit: PullRequestEdit; changes: Partial<PullRequestEdit> } };
            merge: { readonly single: { method: MergeMethod } };
            close: 'single';
            setDraft: { readonly single: { isDraft: boolean } };
            checkout: 'single';
            checkoutBase: 'single';
            confirmDeleteBranch: 'single';
            deleteBranch: 'single';
          };
          states: { files: {}; detail: {} };
        };
      };
    };
  };
};

export type PullRequestEvent =
  /** The surface started over a folder, or over none (`''`): at first, when it moved to another, and when the backend came back */
  | { type: 'CODE_STARTED'; directory: string }
  /** The repository's commits or its branches moved, which is all of it a pull request is read from */
  | { type: 'repository.CHANGED' }
  /** The app is signed in to GitHub as somebody else, or as nobody */
  | { type: 'github.ACCOUNT_CHANGED' }
  /** The panel is looked at: one just chosen (`isNew`) is brought up to date */
  | { type: 'pr.SHOWN'; isNew: boolean }
  | { type: 'pr.HIDDEN' }
  | { type: 'pr.REFRESH' }
  | { type: 'pr.SELECT'; number: number }
  | { type: 'pr.BACK_TO_BRANCH' }
  | { type: 'pr.VIEW_FILES' }
  | { type: 'pr.VIEW_DETAILS' }
  | { type: 'pr.VIEW_DIFF'; path: string; originalPath?: string }
  | { type: 'pr.OPEN_FILE'; path: string }
  | { type: 'pr.NEW_PR' }
  | ({ type: 'pr.CREATE' } & NewAsked)
  | { type: 'pr.SAVE_EDIT'; edit: PullRequestEdit }
  | { type: 'pr.MERGE'; method: MergeMethod }
  | { type: 'pr.CLOSE' }
  | { type: 'pr.TOGGLE_DRAFT' }
  | { type: 'pr.CHECKOUT' }
  /** Goes to the branch it is merged into, as the remote has it now */
  | { type: 'pr.CHECKOUT_BASE' }
  /** Asks the person first */
  | { type: 'pr.DELETE_BRANCH' }
  | { type: 'pr.SET_COMMENT_TAB'; tab: 'discussion' | 'reviews' }
  | { type: 'pr.DISMISS_ERROR' }
  | (PartReport & { from?: string });

/** What is known of a folder's pull requests before anything is asked */
const UNREAD: Omit<OpenData, 'directory'> = { access: null, branchPR: undefined, baseBranch: '', compared: {}, failure: null };

/** What the branch has is asked anew */
const UNKNOWN = { at: 'open.unknown', data: { branchPR: undefined, failure: null } } as const;

/** Whether GitHub shows the app nothing of the repository's pull requests, rather than not doing one thing asked of it */
const isOfAccess = (reason: GitHubApiFailure | undefined): reason is GitHubApiFailure =>
  reason === 'signed-out' || reason === 'not-github' || reason === 'missing-scope' || reason === 'sso';

/** What a refusal leaves to be said. One of the access is newer than what is being asked about that */
function refused(
  { failure }: { failure: Refusal },
  { cancel }: { cancel(name: 'access'): void },
): Pick<OpenData, 'access'> | Pick<OpenData, 'failure'> {
  if (!isOfAccess(failure.reason)) return { failure };
  cancel('access');
  return { access: { reason: failure.reason, message: failure.message } };
}

/** Asks what the branch has, and whether GitHub lets the app at it unless it does */
function checkBranch({ data, call }: { data: Read<Pick<OpenData, 'access'>>; call(name: 'access' | 'branchPR'): void }): void {
  if (data.access !== 'ok') call('access');
  call('branchPR');
}

interface CompareScope {
  data: Read<Pick<OpenData, 'compared'>>;
  call(name: 'compare', key: string, input: Comparison['input']): void;
}

/** Reads the files of a comparison, unless they are held and the repository has not changed since */
function compare({ key, input }: Comparison, { data: { compared }, call }: CompareScope): void {
  if (!compared[key] || compared[key].isStale) call('compare', key, input);
}

/** What is held once the repository has changed: it stays to be seen until it was read again */
const outdated = ({ compared }: Read<Pick<OpenData, 'compared'>>) => ({
  branchPR: undefined,
  compared: Object.fromEntries(Object.entries(compared).map(([key, { files }]) => [key, { files, isStale: true }])),
});

/** Shows what the branch has: its pull request, or that there is none */
function showBranch(pr: Read<GhPullRequest> | null, scope: CompareScope) {
  if (!pr) return { at: 'open.none', data: { branchPR: null, failure: null } } as const;
  compare(comparisonOf(pr), scope);
  return { at: 'open.selected', data: { branchPR: pr, failure: null, pr, isPicked: false, details: null } } as const;
}

const aboutShown = ({ directory, pr: { number } }: OverFolder & Read<Pick<SelectedData, 'pr'>>) => ({ directory, number });

/** What GitHub made of the one shown, and with it of the branch's own where that is the same */
const changed = ({ pr, branchPR }: Read<Pick<OpenData, 'branchPR'> & Pick<SelectedData, 'pr'>>, change: Partial<GhPullRequest>) => ({
  pr: { ...pr, ...change },
  branchPR: branchPR?.number === pr.number ? { ...branchPR, ...change } : branchPR,
});

/** The description as it was written: what is shown has its images at addresses that expire */
export const writtenBody = ({ body, rawBody }: Read<GhPullRequest>): string => rawBody ?? body;

/** Whether its branch can be deleted: one of the checkout's remote that no other open pull request is from */
export const isBranchDeletable = ({ state, headInRemote, openFromSameHead = [] }: Read<GhPullRequest>): boolean =>
  state !== 'OPEN' && headInRemote === true && openFromSameHead.length === 0;

/** The edit is over once GitHub has it, unless more was typed into it since */
function letGoOfEdit(url: string, { title, body, base }: PullRequestEdit): void {
  const draft = editDraft(url);
  if (draft.value?.title === title && draft.value.body === body && draft.value.base === base) draft.value = null;
}

/** What checking one out did, said of the branch it is checked out as */
const CHECKED_OUT: Record<BranchCheckout, (branch: string) => string> = {
  'created': (branch) => `You're now on ${branch}.`,
  'current': (branch) => `You're now on ${branch}, which was up to date with the pull request.`,
  'fast-forwarded': (branch) => `You're now on ${branch}, which was updated to the pull request's latest commit.`,
  'kept': (branch) => `You're now on ${branch}. It wasn't updated, because it has commits that aren't in the pull request.`,
};

export const pullRequestState = state<PullRequestShape, PullRequestEvent>()({
  data: { isPanelShown: false, commentTab: 'discussion' },
  initial: 'closed',
  states: {
    closed: {},
    open: {
      data: { directory: given, ...UNREAD },
      initial: 'unknown',
      starts: (start) => ({ list: start(prListState, { given: folderOf }) }),
      calls: ({ single, each }) => ({
        access: single('pullRequests', 'checkAccess', {
          args: folderOf,
          done: (outcome, scope) => {
            if (!outcome.ok) return { data: refused(outcome, scope) };
            const { access, message = '' } = outcome.value;
            return { data: { access: access === 'ok' ? access : { reason: access, message } } };
          },
        }),
        branchPR: single('pullRequests', 'findForBranch', {
          whenPending: 'restart',
          args: folderOf,
          done: (outcome, scope) => {
            if (!outcome.ok) return { data: refused(outcome, scope) };
            scope.raise({ type: 'BRANCH_READ', pr: outcome.value });
          },
        }),
        pick: single('pullRequests', 'readDetails', {
          whenPending: 'restart',
          args: inFolder,
          done: (outcome, scope) => {
            if (!outcome.ok) return { data: refused(outcome, scope) };
            const { pr, comments, fetchedAt } = outcome.value;
            compare(comparisonOf(pr), scope);
            return { at: 'open.selected', data: { pr, isPicked: true, details: { comments, readAt: fetchedAt } } };
          },
        }),
        // One under way goes on where it is asked again: it fetches, and the repository has changed by that already
        compare: each('pullRequests', 'readBranchDiff', {
          args: (_key, input, data) => inFolder(input, data),
          done: (outcome, scope) => {
            if (!outcome.ok) return { data: refused(outcome, scope) };
            return { data: { compared: { ...scope.data.compared, [scope.key]: { files: outcome.value, isStale: false } } } };
          },
        }),
      }),
      on: {
        'pr.SHOWN': ({ isNew }, scope) => {
          if (!isNew && scope.data.branchPR !== undefined) return { data: { isPanelShown: true } };
          checkBranch(scope);
          return { data: { isPanelShown: true, failure: null } };
        },
        'pr.REFRESH': (_event, scope) => {
          checkBranch(scope);
          return { data: { failure: null } };
        },
        'repository.CHANGED': (_event, scope) => {
          if (scope.data.isPanelShown) checkBranch(scope);
          else scope.cancel('branchPR');
          return { data: outdated(scope.data) };
        },
        'github.ACCOUNT_CHANGED': (_event, { cancel, raise }) => {
          cancel('access');
          raise({ type: 'repository.CHANGED' });
          return { data: { access: null } };
        },
        'pr.SELECT': ({ number }, { call }) => {
          call('pick', { number });
          return { data: { failure: null } };
        },
        'pr.NEW_PR': (_event, { cancel }) => {
          cancel('pick');
          return { at: 'open.create', data: { failure: null, suggested: null } };
        },
        'pr.VIEW_DIFF': ({ path, originalPath }, { data: { directory, baseBranch }, report }) => {
          report({ type: 'PR_OPEN_DIFF', of: { folder: directory, path, originalPath, ...comparisonWith(baseBranch).input } });
        },
        'pr.OPEN_FILE': ({ path }, { data: { directory }, report }) => {
          report({ type: 'PR_OPEN_FILE', path, checkoutOf: directory });
        },
        'pr.DISMISS_ERROR': () => ({ data: { failure: null } }),
        'GITHUB_FAILED': ({ failure }, scope) => ({ data: refused({ failure }, scope) }),
        'GITHUB_FAILURE_OVER': () => ({ data: { failure: null } }),
      },
      internal: {
        BRANCH_READ: ({ pr }, scope) => showBranch(pr, scope),
      },
      states: {
        unknown: {
          setup: (scope) => {
            if (scope.data.isPanelShown) checkBranch(scope);
          },
        },
        none: {
          setup: ({ call }) => {
            call('base');
          },
          calls: ({ single }) => ({
            base: single('pullRequests', 'suggestBase', {
              args: folderOf,
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                compare(comparisonWith(outcome.value), scope);
                return { data: { baseBranch: outcome.value } };
              },
            }),
          }),
          on: {
            // Another branch may be checked out, or this one have moved: what is being read is of how it was
            'repository.CHANGED': (_event, { data, cancel }) => {
              cancel('branchPR');
              cancel('compare', comparisonWith(data.baseBranch).key);
              return { at: 'open.unknown', data: outdated(data) };
            },
          },
        },
        create: {
          data: { suggested: null },
          loads: (load) => ({
            suggested: load('pullRequests', 'suggestText', {
              from: ['directory'],
              args: folderOf,
              done: (outcome, scope) => ({ data: outcome.ok ? { suggested: outcome.value } : refused(outcome, scope) }),
            }),
          }),
          calls: ({ single }) => ({
            create: single({
              args: ({ title, body, base, isDraft, branch }, { directory, baseBranch }) => ({
                asked: { directory, title, body, base: base || baseBranch || undefined, draft: isDraft },
                branch,
              }),
              work: ({ asked, branch }) =>
                taking(ask('pullRequests', 'create', asked), () => (newDraft(asked.directory, branch).value = {})),
              done: (work, scope) => {
                const outcome = endOf(work);
                if (!outcome.ok) return { data: refused(outcome, scope) };
                scope.call('branchPR');
                const pr = outcome.value;
                return { at: 'open.selected.detail', data: { branchPR: pr, pr, isPicked: false, details: { comments: [], readAt: 0 } } };
              },
            }),
          }),
          on: {
            'pr.CREATE': ({ title, body, base, isDraft, branch }, { snapshot, call }) => {
              if (snapshot.pending.create) return;
              call('create', { title, body, base, isDraft, branch });
              return { data: { failure: null } };
            },
            'pr.VIEW_FILES': (_event, scope) =>
              scope.data.branchPR === undefined || scope.snapshot.pending.branchPR ? UNKNOWN : showBranch(scope.data.branchPR, scope),
          },
          internal: {
            // What is being written is not left for it
            BRANCH_READ: ({ pr }) => ({ data: { branchPR: pr } }),
          },
        },
        selected: {
          data: { pr: given, isPicked: given, details: given },
          initial: 'files',
          starts: (start) => ({
            discussion: start(discussionState, {
              given: ({ directory, pr, details }) => ({ directory, number: pr.number, url: pr.url, comments: details?.comments ?? null }),
            }),
          }),
          calls: ({ single }) => ({
            refresh: single('pullRequests', 'readDetails', {
              whenPending: 'restart',
              args: aboutShown,
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                scope.raise({ type: 'DETAILS_READ', details: outcome.value });
              },
            }),
            update: single({
              args: ({ edit, changes }, data) => ({ asked: { ...aboutShown(data), ...changes }, edit, url: data.pr.url }),
              work: ({ asked, edit, url }) => taking(ask('pullRequests', 'update', asked), () => letGoOfEdit(url, edit)),
              done: (work, scope) => {
                const outcome = endOf(work);
                if (!outcome.ok) return { data: refused(outcome, scope) };
                const { data, input, call, raise } = scope;
                const { title, body, base } = input.changes;
                call('branchPR');
                const after = changed(data, {
                  ...(title !== undefined && { title }),
                  ...(body !== undefined && { body, rawBody: body }),
                  ...(base !== undefined && { baseRefName: base }),
                });
                if (outcome.value) raise({ type: 'DETAILS_READ', details: outcome.value });
                else compare(comparisonOf(after.pr), scope);
                return { data: after };
              },
            }),
            merge: single('pullRequests', 'merge', {
              // GitHub refuses it where the head has moved since the one shown
              args: ({ method }, data) => ({ ...aboutShown(data), method, sha: data.pr.headRefOid }),
              done: (outcome, scope) => {
                if (outcome.ok) {
                  scope.call('branchPR');
                  return { data: changed(scope.data, { state: 'MERGED' }) };
                }
                const { failure } = outcome;
                if ('details' in failure && failure.details) scope.raise({ type: 'DETAILS_READ', details: failure.details });
                return { data: refused(outcome, scope) };
              },
            }),
            close: single('pullRequests', 'close', {
              args: aboutShown,
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                scope.call('branchPR');
                return { data: changed(scope.data, { state: 'CLOSED' }) };
              },
            }),
            setDraft: single('pullRequests', 'setDraft', {
              args: ({ isDraft }, data) => ({ ...aboutShown(data), isDraft }),
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                if (outcome.value) scope.raise({ type: 'DETAILS_READ', details: outcome.value });
                return { data: changed(scope.data, { isDraft: scope.input.isDraft }) };
              },
            }),
            checkout: single('pullRequests', 'checkout', {
              args: aboutShown,
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                const { branch, checkout } = outcome.value;
                notify({ kind: 'success', title: `Checked out #${scope.data.pr.number}`, text: CHECKED_OUT[checkout](branch) });
              },
            }),
            checkoutBase: single('sourceControl', 'checkout', {
              args: ({ directory, pr }) => ({ directory, branch: pr.baseRefName, pull: true }),
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                scope.report({ type: 'PR_SELECT_PANEL', panel: 'commit' });
              },
            }),
            confirmDeleteBranch: single({
              args: ({ pr }) => pr.headRefName,
              work: (branch) =>
                confirm({
                  title: `Delete ${branch} on GitHub?`,
                  text: 'Its commits stay in the pull request.',
                  action: 'Delete branch',
                  danger: true,
                }),
              done: (outcome, { call }) => {
                if (!outcome.ok || !outcome.value) return;
                call('deleteBranch');
                return { data: { failure: null } };
              },
            }),
            deleteBranch: single('pullRequests', 'deleteBranch', {
              args: aboutShown,
              done: (outcome, scope) => {
                if (!outcome.ok) return { data: refused(outcome, scope) };
                scope.cancel('branchPR');
                const { isPicked, branchPR, pr } = scope.data;
                if (isPicked && branchPR?.number !== pr.number) return UNKNOWN;
                // GitHub goes on finding this one by its branch's name, which nothing is under any more
                return { at: 'open.none', data: { branchPR: null } };
              },
            }),
          }),
          on: {
            'pr.REFRESH': (_event, scope) => {
              checkBranch(scope);
              scope.call('refresh');
              return { data: { failure: null } };
            },
            'pr.SELECT': ({ number }, { data, call, cancel }) => {
              if (number === data.pr.number) {
                cancel('pick');
                call('refresh');
              } else {
                call('pick', { number });
              }
              return { at: 'open.selected.files', data: { failure: null } };
            },
            'pr.BACK_TO_BRANCH': (_event, { cancel }) => {
              cancel('pick');
              return UNKNOWN;
            },
            'pr.VIEW_FILES': () => ({ at: 'open.selected.files', data: { failure: null } }),
            'pr.VIEW_DETAILS': () => ({ at: 'open.selected.detail', data: { failure: null } }),
            'pr.VIEW_DIFF': ({ path, originalPath }, { data: { directory, pr }, report }) => {
              report({ type: 'PR_OPEN_DIFF', of: { folder: directory, path, originalPath, ...comparisonOf(pr).input } });
            },
            'pr.SAVE_EDIT': ({ edit }, { data: { pr }, snapshot, call }) => {
              if (snapshot.pending.update) return;
              const changes = {
                ...(edit.title !== pr.title && { title: edit.title }),
                ...(edit.body !== writtenBody(pr) && { body: edit.body }),
                ...(edit.base !== pr.baseRefName && { base: edit.base }),
              };
              if (Object.keys(changes).length > 0) call('update', { edit, changes });
              else editDraft(pr.url).value = null;
              return { data: { failure: null } };
            },
            'pr.MERGE': ({ method }, { snapshot, call }) => {
              if (snapshot.pending.merge) return;
              call('merge', { method });
              return { data: { failure: null } };
            },
            'pr.CLOSE': (_event, { snapshot, call }) => {
              if (snapshot.pending.close) return;
              call('close');
              return { data: { failure: null } };
            },
            'pr.TOGGLE_DRAFT': (_event, { data, snapshot, call }) => {
              if (snapshot.pending.setDraft) return;
              call('setDraft', { isDraft: !data.pr.isDraft });
              return { data: { failure: null } };
            },
            'pr.CHECKOUT': (_event, { data, snapshot, call }) => {
              if (data.pr.state !== 'OPEN' || snapshot.pending.checkout) return;
              call('checkout');
              return { data: { failure: null } };
            },
            'pr.CHECKOUT_BASE': (_event, { snapshot, call }) => {
              if (snapshot.pending.checkoutBase) return;
              call('checkoutBase');
              return { data: { failure: null } };
            },
            'pr.DELETE_BRANCH': (_event, { data, call }) => {
              if (isBranchDeletable(data.pr)) call('confirmDeleteBranch');
            },
          },
          internal: {
            BRANCH_READ: ({ pr: found }, scope) => {
              const { data, call } = scope;
              if (data.isPicked) return { data: { branchPR: found } };
              if (found?.number !== data.pr.number) return showBranch(found, scope);
              if (found.updatedAt === data.pr.updatedAt) {
                compare(comparisonOf(found), scope);
                return { data: { branchPR: found } };
              }
              // What GitHub says of it now, over what its details said beside that until they are read again
              if (data.details) call('refresh');
              else compare(comparisonOf(found), scope);
              return { data: { branchPR: found, pr: { ...data.pr, ...found } } };
            },
            DETAILS_READ: ({ details: { pr, comments, fetchedAt } }, { data, call, tell, child }) => {
              // Read before the ones shown, and answered after them
              if (fetchedAt < (data.details?.readAt ?? 0)) return;
              const { key, input } = comparisonOf(pr);
              call('compare', key, input);
              tell(child('discussion'), { type: 'COMMENTS_READ', comments });
              return { data: { pr, details: { comments, readAt: fetchedAt } } };
            },
          },
          states: {
            files: {},
            detail: {
              setup: ({ data, snapshot, call }) => {
                if (!data.details && !snapshot.pending.refresh) call('refresh');
              },
            },
          },
        },
      },
    },
  },
  on: {
    // Nothing of one folder is left on the next: it is all asked again
    CODE_STARTED: ({ directory }) => (directory ? { at: 'open', data: { directory, ...UNREAD } } : { at: 'closed' }),
    'pr.SHOWN': () => ({ data: { isPanelShown: true } }),
    'pr.HIDDEN': () => ({ data: { isPanelShown: false } }),
    'pr.SET_COMMENT_TAB': ({ tab }) => ({ data: { commentTab: tab } }),
  },
});
