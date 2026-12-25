// The guides as they are read: found by their words and by the feature they are about, and led to from one another
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { HelpArticle } from '@apackdev/sdk/framework';
import { openHelp } from '@apackdev/sdk/fe';
import { byRole, settle } from '@apackdev/sdk/testing/fe';

// The editor that draws an article, as far as the page is concerned: the text, and a link that is followed
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', () => ({
  default: defineComponent({
    props: ['modelValue', 'openViewerLink'],
    setup: (props) => () =>
      h('div', [
        props.modelValue,
        ...[...(props.modelValue as string).matchAll(/\]\((\S+)\)/g)].map(([, href]) =>
          h('a', { onClick: () => props.openViewerLink(href) }, href),
        ),
      ]),
  }),
}));

import { arrived } from '../../transport/main-process.ts';
import { openSettingsWindow, type SettingsWindow } from './settings-window.ts';

const article = (packId: string, id: string, title: string, body: string, features?: string[]): HelpArticle => ({
  packId,
  packName: packId === 'first' ? 'First Pack' : 'Second Pack',
  id,
  title,
  body,
  features,
});
const articles = [
  article('first', 'sign-in', 'How do I sign in?', 'With OAuth. See [the keys](https://help.apack.invalid/second/keys/all).', ['tasks']),
  article('first', 'runs', 'Where are past runs?', 'In the list.'),
  article('second', 'keys/all', 'Which keys are there?', 'See [the web](https://example.com/keys).', ['notes']),
];

let settingsWindow: SettingsWindow;
beforeEach(async () => {
  settingsWindow = await openSettingsWindow();
  settingsWindow.backend.show('host/help catalog', { ok: true, value: { articles }, commit: 0 });
  openHelp();
  await settingsWindow.draw();
  await settle();
});
afterEach(() => settingsWindow.close());

const reader = () => document.querySelector<HTMLElement>('[data-testid="help-reader"]')!;
/** The packs and the articles that are offered, as they are read down the page */
const offered = () => [...reader().querySelectorAll('h3, li button')].map(({ textContent }) => textContent!.trim());
const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};

it('says why the guides can’t be read, beside those it has, and not that there are none', async () => {
  const refuse = async () => {
    settingsWindow.backend.show('host/help catalog', { ok: false, error: 'the list is broken', commit: 0 });
    await arrived();
    await settle();
  };
  await refuse();
  expect(reader().querySelector('[role="alert"]')?.textContent).toContain("Couldn't load the articles again: the list is broken");
  expect(offered()).toContain('How do I sign in?');
  await settingsWindow.close();

  settingsWindow = await openSettingsWindow();
  openHelp();
  await settingsWindow.draw();
  await refuse();
  expect(reader().querySelector('[role="alert"]')?.textContent).toMatch(/Couldn't load the articles.*the list is broken/);
  expect(reader().textContent).not.toContain('No articles');
});

it('has each pack’s guides under its name', () => {
  expect(offered()).toEqual(['First Pack', 'How do I sign in?', 'Where are past runs?', 'Second Pack', 'Which keys are there?']);
});

it('finds a guide by a word in it, and has it found again on the way back', async () => {
  const search = byRole('searchbox', 'Search help') as HTMLInputElement;
  search.value = 'oauth';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  expect(offered()).toEqual(['First Pack', 'How do I sign in?']);
  await click('button', 'How do I sign in?');
  expect(document.querySelector('[data-testid="help-article-title"]')!.textContent).toBe('How do I sign in?');
  await click('button', 'Back');
  expect(offered()).toEqual(['First Pack', 'How do I sign in?']);
});

it('says what it found nothing of', async () => {
  const search = byRole('searchbox', 'Search help') as HTMLInputElement;
  search.value = 'zeppelin';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  expect(offered()).toEqual([]);
  expect(reader().textContent).toContain('Nothing matches “zeppelin”');
});

it('has the guides of one feature when they are asked for', async () => {
  openHelp({ packId: 'second', featureId: 'notes' });
  await settle();
  expect(offered()).toEqual(['Second Pack', 'Which keys are there?']);
  expect(byRole('combobox', 'Filter help by feature').textContent).toContain('Second Pack · notes');
});

it('leads from one guide to another, and to the web', async () => {
  const openExternal = vi.fn();
  Object.assign(window.electronAPI!.shell, { openExternal });
  await click('button', 'How do I sign in?');
  reader().querySelector('a')!.click();
  await settle();
  expect(document.querySelector('[data-testid="help-article-title"]')!.textContent).toBe('Which keys are there?');
  expect(openExternal).not.toHaveBeenCalled();
  reader().querySelector('a')!.click();
  expect(openExternal).toHaveBeenCalledWith('https://example.com/keys');
});

it('leads back from a guide that was opened from elsewhere, and offers no way back where there is none', async () => {
  expect(reader().querySelector('[aria-label="Back"]')).toBeNull();
  openHelp({ packId: 'first', articleId: 'runs' });
  await settle();
  await click('button', 'Back');
  expect(offered()).toHaveLength(5);
  expect(reader().querySelector('[aria-label="Back"]')).toBeNull();
});

it('says that a guide is gone, and leads back to those there are', async () => {
  openHelp({ packId: 'first', articleId: 'moved' });
  await settle();
  expect(reader().textContent).toContain('This article is no longer available');
  await click('button', 'Browse all help');
  expect(offered()).toHaveLength(5);
});
