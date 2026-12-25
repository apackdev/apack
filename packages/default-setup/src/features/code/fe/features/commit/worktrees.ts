// The worktrees of the repository, and adding, removing and going to one, of which the newest asked for counts.
import { given } from '@apackdev/state';
import type { WorktreeEntry } from '@apackdev/git';
import { state } from '#generated/fe.ts';
import { folderOf, inFolder } from '../../utils/in-folder.ts';
import { failed, type PartReport } from './reports.ts';

type WorktreesShape = {
  data: { directory: string; list: WorktreeEntry[] };
  reports: PartReport;
  loads: { list: 'single' };
  calls: {
    add: { readonly single: { path: string; branch?: string; createBranch?: boolean } };
    remove: { readonly single: { path: string } };
    switchTo: { readonly single: { path: string } };
  };
};

export type WorktreesEvent =
  | { type: 'READ' }
  | { type: 'ADD'; path: string; branch?: string; createBranch?: boolean }
  | { type: 'REMOVE'; path: string }
  | { type: 'SWITCH_TO'; path: string };

/** Whether one is being added, removed or gone to */
export const isWorking = ({ pending }: { readonly pending: { add: boolean; remove: boolean; switchTo: boolean } }): boolean =>
  pending.add || pending.remove || pending.switchTo;

/** Leaves what is under way for what was asked for since */
function leaveOther({ cancel }: { cancel(name: 'add' | 'remove' | 'switchTo'): void }) {
  cancel('add');
  cancel('remove');
  cancel('switchTo');
}

export const worktreesState = state<WorktreesShape, WorktreesEvent>()({
  data: { directory: given, list: [] },
  loads: (load) => ({
    list: load('sourceControl', 'readWorktrees', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { report }) => (outcome.ok ? { data: { list: outcome.value } } : failed(outcome, { report })),
    }),
  }),
  calls: ({ single }) => ({
    add: single('sourceControl', 'addWorktree', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (outcome.ok) reload('list');
        else failed(outcome, { report });
      },
    }),
    remove: single('sourceControl', 'removeWorktree', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (outcome.ok) reload('list');
        else failed(outcome, { report });
      },
    }),
    // The folder it is over is then another, which starts this again
    switchTo: single('sourceControl', 'switchWorktree', {
      args: inFolder,
      done: (outcome, { report }) => (outcome.ok ? undefined : failed(outcome, { report })),
    }),
  }),
  on: {
    READ: (_event, { reload }) => {
      reload('list');
    },
    ADD: ({ path, branch, createBranch }, scope) => {
      leaveOther(scope);
      scope.call('add', { path, branch, createBranch });
    },
    REMOVE: ({ path }, scope) => {
      leaveOther(scope);
      scope.call('remove', { path });
    },
    SWITCH_TO: ({ path }, scope) => {
      leaveOther(scope);
      scope.call('switchTo', { path });
    },
  },
});
