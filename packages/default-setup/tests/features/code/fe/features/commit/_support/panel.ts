// Source control's panel, over a repository whose checkout git has told of.
import type { HistoryCommit } from '@apackdev/git';
import type { Value } from '@apackdev/state';
import type { CheckoutStatus } from '#features/sourceControl/be/types.ts';
import CommitPanel from '#features/code/fe/features/commit/CommitPanel.vue';
import type { CommitShape } from '#features/code/fe/features/commit/state.ts';
import { showPanel, type PanelGiven } from '../../../_support/panel.ts';
import { statusOf } from './commit.ts';

interface Given extends PanelGiven {
  /** What git says of the checkout, but for what is as in one where nothing was changed */
  status?: Partial<CheckoutStatus>;
}

/** Draws the panel over a repository whose status was read, for the test that calls it */
export async function openPanel({ status, ...given }: Given = {}) {
  const h = await showPanel('commit', CommitPanel, given);
  const panel = {
    ...h,
    commit: () => h.child('commit') as Extract<Value<CommitShape>, { at: 'open.hidden' | 'open.shown' }>,
    /** Has a part of source control do what another part of the window asks of it */
    tellPart: (part: 'history' | 'remotes', event: { type: string } & Record<string, unknown>) => {
      const handle = (h.sys.child as (of: unknown, name: string) => unknown)(h.childHandle('commit'), part);
      h.sys.send(handle as never, event as never);
    },
    /** Has git's answer about the checkout be another one, as the button that reads it again does */
    reread: async (now: Partial<CheckoutStatus>) => {
      h.tell('commit', { type: 'commit.REFRESH_STATUS' });
      await h.answer('readStatus', statusOf(now));
    },
  };
  await panel.answer('readStatus', statusOf(status));
  return panel;
}

export type Panel = Awaited<ReturnType<typeof openPanel>>;

/** A commit of the log, on top of another where one is named */
export const commitOf = (hash: string, ...parents: string[]): HistoryCommit => ({
  hash,
  parents,
  subject: `commit ${hash}`,
  authorName: 'A',
  authorEmail: 'a@example.com',
  date: '2026-11-14T00:00:00Z',
  refs: [],
});
