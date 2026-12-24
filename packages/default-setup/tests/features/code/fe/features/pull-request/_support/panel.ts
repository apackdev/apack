// The pull request panel, over a checkout that git has told of. A text is written in a plain field here: what matters is
// what a form holds of it, not how it is edited.
import { vi } from 'vitest';
import type { GitStatusFile } from '@apackdev/git';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import type { GhPRComment, GhPullRequest, GhReviewThread } from '#features/pullRequests/be/types.ts';
import type { CheckoutStatus } from '#features/sourceControl/be/types.ts';
import { pressButton, writeIn } from '../../../_support/on-screen.ts';
import { showPanel, type PanelGiven } from '../../../_support/panel.ts';
import { statusOf } from '../../commit/_support/commit.ts';
import { detailsOf } from './pull-requests.ts';

// A press on a text that is read opens the picture in it, as one on the picture does
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: { modelValue: String, mode: String, label: String },
      emits: ['update:modelValue', 'imageClick'],
      setup:
        (props, { emit }) =>
        () =>
          props.mode === 'editor'
            ? h('textarea', {
                'value': props.modelValue,
                'aria-label': props.label,
                'onInput': (event: Event) => emit('update:modelValue', (event.target as HTMLTextAreaElement).value),
              })
            : h('div', { onClick: () => emit('imageClick', props.modelValue?.match(/\((.*)\)/)?.[1]) }, props.modelValue),
    }),
  };
});
const { default: PullRequestPanel } = await import('#features/code/fe/features/pull-request/PullRequestPanel.vue');

interface Given extends PanelGiven {
  /** What git says of the checkout, but for what is as on a branch `feature` that was pushed */
  status?: Partial<CheckoutStatus>;
}

/** Draws the panel before GitHub has answered anything, for the test that calls it */
export async function drawPanel({ status, ...given }: Given = {}) {
  const h = await showPanel('pr', PullRequestPanel, given);
  const readStatus = () => h.answer('readStatus', statusOf({ branch: 'feature', ...status }));
  await readStatus();

  return {
    ...h,
    /** Has the backend come back, which is asked everything anew */
    reconnect: async () => {
      await h.reconnect();
      await readStatus();
    },
    /** Shows what the pull request says, with what was said about it */
    showDetails: async (pr: GhPullRequest, comments: GhPRComment[] = [], threads: GhReviewThread[] = []) => {
      await pressButton('Details');
      await h.answer('readDetails', detailsOf(pr, comments));
      await h.answer('readThreads', threads);
    },
    /** Shows the files of one picked by its number, in place of the branch's own */
    pick: async (pr: GhPullRequest, comments: GhPRComment[] = []) => {
      h.tell('pr', { type: 'pr.SELECT', number: pr.number });
      await h.answer('readDetails', detailsOf(pr, comments));
    },
  };
}

interface Found extends Given {
  /** The branch's own, which it has none of unless one is given */
  pr?: GhPullRequest | null;
  /** What the branch differs in from the one it would be merged into, or its pull request from the one it is */
  files?: GitStatusFile[];
}

/** Draws the panel, and answers all that it asks at first */
export async function openPanel({ pr = null, files = [], status, ...given }: Found = {}) {
  const h = await drawPanel({ ...given, status: { branch: pr?.headRefName ?? 'feature', ...status } });
  const answerAll = async () => {
    await h.answer('checkAccess', { access: 'ok' });
    await h.answer('findForBranch', pr);
    if (!pr) await h.answer('suggestBase', 'main');
    await h.answer('readBranchDiff', files);
  };
  await answerAll();

  return {
    ...h,
    reconnect: async () => {
      await h.reconnect();
      await answerAll();
    },
  };
}

export type Panel = Awaited<ReturnType<typeof openPanel>>;

const fields = () => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
/** What a field says, or nothing where there is no such field */
export const textIn = (name: string) =>
  fields().find((one) => (one.getAttribute('aria-label') ?? one.labels?.[0]?.textContent?.trim()) === name)?.value;
export const write = (name: string, text: string) => writeIn(byRole('textbox', name), text);

/** Chooses one of a few that stand beside each other */
export async function pressChoice(label: string): Promise<void> {
  byRole('radio', label).click();
  await settle();
}

const labelOf = (element: Element) => element.getAttribute('aria-label') ?? (element.textContent?.trim() || element.getAttribute('title'));
/** What the buttons there are are called */
export const buttons = () => [...document.querySelectorAll('button')].map(labelOf);

/** A comment or a thread, by the name it has */
export const part = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(`article[aria-label="${name}"], section[aria-label="${name}"]`)];
  if (found.length !== 1) throw new Error(`${found.length} parts are called "${name}"`);
  return found[0]!;
};
