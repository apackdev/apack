// The panels beside Code's tabs, and who has the focus as another of them is chosen.
import { expect, it, onTestFinished } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import CodePanels from '#features/code/fe/features/panel.vue';
import { button, focused } from '../../../../_support/page.ts';
import { showPanel } from '../_support/panel.ts';

const title = () => document.querySelector('h2')?.textContent;
/** Presses the button of a panel, which has the focus by that */
async function choose(name: string) {
  button(name).focus();
  button(name).click();
  await settle();
}

it('leaves the focus on the button of the panel that is chosen, and gives it to the box of the search', async () => {
  await showPanel('explorer', CodePanels, {});
  await choose('Pull request');
  expect(title()).toBe('Pull request');
  expect(focused()).toBe('Pull request');
  await choose('Source control');
  expect([title(), focused()]).toEqual(['Source control', 'Source control']);
  await choose('Search');
  expect(title()).toBe('Search');
  expect(document.activeElement?.tagName).toBe('INPUT');
});

it('takes the focus from nobody as a panel is chosen from elsewhere', async () => {
  const h = await showPanel('explorer', CodePanels, {});
  h.send({ type: 'SELECT_PANEL', panel: 'pr' });
  await settle();
  expect(document.activeElement, 'nobody had it').toBe(document.body);

  const elsewhere = document.body.appendChild(document.createElement('input'));
  onTestFinished(() => elsewhere.remove());
  elsewhere.focus();
  h.send({ type: 'SELECT_PANEL', panel: 'commit' });
  await settle();
  expect(title()).toBe('Source control');
  expect(document.activeElement).toBe(elsewhere);
});
