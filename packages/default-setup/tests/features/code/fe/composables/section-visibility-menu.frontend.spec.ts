// The menu a section of Code's side panel has: which of the sections are shown, and showing or hiding another
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { useSettings } from '#generated/settings-fe.ts';
import { useSectionVisibilityMenu } from '#features/code/fe/composables/useSectionVisibilityMenu.ts';
import { button, focused, mount, press, pressMenuKey, unmountAll } from '../../../../_support/page.ts';

beforeEach(() => {
  startFeTestRuntime({ settings: fakeSettings({ features: { 'default-setup/code': { showWorktrees: true } } }) });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const Section = defineComponent(() => {
  const items = useSectionVisibilityMenu(useSettings('code').value);
  return () => h(ContextMenu, { items: items.value, label: 'Sections' }, () => h('div', [h('button', 'Changes')]));
});

/** The rows of the open menu, each with whether it is on */
const rows = () =>
  Object.fromEntries(
    [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((row) => [row.textContent?.trim(), row.getAttribute('aria-checked')]),
  );

it('says which sections are shown, and shows and hides one after another', async () => {
  await mount(Section);
  button('Changes').focus();
  await pressMenuKey();
  expect(rows()).toEqual({ Commits: 'true', Stashes: 'false', Worktrees: 'true' });

  await press('ArrowDown');
  expect(focused()).toBe('Stashes');
  await press('Enter');
  await expect.poll(rows).toEqual({ Commits: 'true', Stashes: 'true', Worktrees: 'true' });

  // Commits are shown until somebody hides them, so nothing kept for them means shown
  await press('ArrowUp');
  expect(focused()).toBe('Commits');
  await press('Enter');
  await expect.poll(rows).toEqual({ Commits: 'false', Stashes: 'true', Worktrees: 'true' });

  await press('Escape');
  await expect.poll(focused).toBe('Changes');
  expect(rows()).toEqual({});
});
