// Escape in the pull request panel closes what is open, and is left to the rest of the window when nothing is
import { afterEach, expect, it } from 'vitest';
import PRActionBar from '#features/code/fe/features/pull-request/PRActionBar.vue';
import PRSelector from '#features/code/fe/features/pull-request/PRSelector.vue';
import { focused, mount, press, unmountAll } from '../../../../../_support/page.ts';

afterEach(unmountAll);

const pr = {
  number: 3,
  title: 'PR 3',
  body: '',
  baseRefName: 'main',
  headRefName: 'feature',
  state: 'OPEN',
  isDraft: false,
  author: { login: 'me' },
  createdAt: '',
  url: '',
};
const opener = () => document.querySelector<HTMLElement>('[aria-expanded]')!;

it.each([
  [
    'the list of pull requests',
    PRSelector,
    { selectedPR: null, reading: null, list: { state: 'open', query: '', prs: [], next: null, read: true } },
  ],
  [
    'the ways to merge',
    PRActionBar,
    {
      pr,
      isMerging: false,
      isClosing: false,
      isTogglingDraft: false,
      isDeletingBranch: false,
      canDeleteBranch: false,
      isCheckingOut: false,
      isCheckedOut: false,
    },
  ],
])('closes %s', async (_what, component, props) => {
  await mount(component, props);
  opener().focus();
  const name = focused();
  await press('Enter');
  expect(opener().getAttribute('aria-expanded')).toBe('true');

  expect(await press('Escape')).toBe(true);
  expect(opener().getAttribute('aria-expanded')).toBe('false');
  expect(focused()).toBe(name);
  expect(await press('Escape')).toBe(false);
});
