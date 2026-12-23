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

/** Opens the menu of the section, and answers its rows with whether each is on */
async function openMenu() {
  button('Changes').focus();
  await pressMenuKey();
  return Object.fromEntries(
    [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((row) => [row.textContent?.trim(), row.getAttribute('aria-checked')]),
  );
}

it('says which sections are shown, and shows or hides the one chosen', async () => {
  await mount(Section);
  expect(await openMenu()).toEqual({ Commits: 'true', Stashes: 'false', Worktrees: 'true' });

  await press('ArrowDown');
  expect(focused()).toBe('Stashes');
  await press('Enter');
  await expect.poll(focused).toBe('Changes');
  expect(await openMenu()).toEqual({ Commits: 'true', Stashes: 'true', Worktrees: 'true' });

  // Commits are shown until somebody hides them, so nothing kept for them means shown
  await press('Enter');
  await expect.poll(focused).toBe('Changes');
  expect(await openMenu()).toEqual({ Commits: 'false', Stashes: 'true', Worktrees: 'true' });
});
