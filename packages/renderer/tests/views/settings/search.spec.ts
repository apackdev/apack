// A search of all settings: those it finds are changed right there, each under the page it is on, which is a press away.
// The search across everything finds the same pages
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { searchSettings } from '@/views/settings/search';
import { openSettingsWindow, settingsOf, textSettings, type SettingsWindow } from './settings-window.ts';

let settingsWindow: SettingsWindow;
beforeEach(async () => {
  settingsWindow = await openSettingsWindow({
    settings: settingsOf(
      {
        features: { 'first/tasks': textSettings('Tasks', 'Order', 'Color') },
        packs: { first: { assistant: textSettings('Assistant', 'Greeting') } },
      },
      { features: { 'first/tasks': { Order: 'By date' } } },
    ),
    commands: [
      {
        key: 'host/application/side-panel',
        id: 'side-panel',
        surface: 'host/application',
        label: 'Window',
        title: 'Show or hide the side panel',
        initial: 'cmd+b',
        shortcut: 'cmd+shift+b',
        everywhere: true,
        event: { type: 'TOGGLE_INSPECTION_PANEL' },
      },
    ],
  });
  await settingsWindow.draw();
});
afterEach(() => settingsWindow.close());

async function search(text: string) {
  const field = byRole('searchbox', 'Search settings') as HTMLInputElement;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}
const found = () => [...document.querySelectorAll('h2')].map((heading) => heading.textContent!.trim());

it('shows the settings with these words, to be changed where they are', async () => {
  await search('order');
  expect(found()).toEqual(['Tasks']);
  const field = byRole('textbox', 'Order') as HTMLInputElement;
  expect(field.value).toBe('By date');
  expect(document.querySelectorAll('section input')).toHaveLength(1);
  field.focus();
  field.value = 'By name';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
  await settle();
  expect(settingsWindow.backend.asked.map(({ name, args }) => [name, args])).toMatchObject([
    ['update', { target: { kind: 'feature', featureRef: 'first/tasks' }, path: ['Order'], value: 'By name' }],
  ]);
});

it.each([
  ['a page by what it is called', 'json', 'JSON'],
  ['a page by what is on it', 'anthropic', 'Providers'],
  ['a setting of the app', 'dark light', 'Application'],
  ['a command that has keys', 'side panel', 'Shortcuts'],
  ['where a surface is shown that is hidden', 'developer', 'Application'],
  ['a setting of a pack', 'greet', 'Assistant'],
])('finds %s, and opens it', async (_name, words, page) => {
  await search(words);
  expect(found()).toEqual([page]);
  [...document.querySelectorAll<HTMLElement>('h2 button')].at(0)!.click();
  await settle();
  expect(document.querySelector('[data-testid="settings-pages"] [aria-current]')?.textContent?.trim()).toBe(page);
  expect((byRole('searchbox', 'Search settings') as HTMLInputElement).value).toBe('');
});

it('finds a command by its keys too, and changes them where they are found', async () => {
  await search('cmd+shift+b');
  expect(found()).toEqual(['Shortcuts']);
  byRole('button', 'Clear Show or hide the side panel').click();
  await settle();
  expect(settingsWindow.backend.asked.map(({ name, args }) => [name, args])).toMatchObject([
    ['update', { target: { kind: 'app' }, path: ['shortcuts', 'host/application/side-panel'], value: null }],
  ]);
});

it('says that there is nothing with these words', async () => {
  await search('zeppelin');
  expect(found()).toEqual([]);
  expect(document.body.textContent).toContain('Nothing is called “zeppelin”');
});

/** Two packs that call a page of theirs alike */
const alike = settingsOf({
  packs: { first: { assistant: textSettings('Assistant', 'Greeting') }, second: { assistant: textSettings('Assistant', 'Voice') } },
});

it('says whose page it is that is called as another is', async () => {
  await settingsWindow.showSettings({ ...alike, revision: 1 });
  await search('voice');
  expect([...document.querySelectorAll('h2 > :not(svg)')].map(({ textContent }) => textContent)).toEqual(['Assistant', 'second']);
});

describe('the search across everything', () => {
  const find = (text: string) => searchSettings({ text, limit: 6 }).map(({ title, detail }) => [title, detail]);

  it('finds a page, which it opens, before those that only speak of what it is called', () => {
    const [first, ...others] = searchSettings({ text: 'packs', limit: 6 });
    const whatItIsFor = expect.stringMatching(/\w/);
    expect(first).toEqual({ id: 'packs', title: 'Installed packs', detail: whatItIsFor, open: { type: 'PAGE.OPEN', page: 'packs' } });
    expect(others.map(({ title }) => title)).toEqual(['Help']);
  });

  it('names the settings that it finds on a page', () => {
    expect(find('order')).toEqual([['Tasks', 'Order']]);
    expect(find('side panel')).toEqual([['Shortcuts', 'Show or hide the side panel']]);
  });

  it('says whose page it is that is called as another is', async () => {
    await settingsWindow.showSettings({ ...alike, revision: 1 });
    expect(find('assistant')).toEqual([
      ['Assistant', 'first'],
      ['Assistant', 'second'],
    ]);
    expect(find('voice')).toEqual([['Assistant', 'second · Voice']]);
  });

  it('lists every page where nothing is typed, and no more than were asked for', () => {
    const pages = searchSettings({ text: '', limit: 50 }).map(({ title }) => title);
    expect(pages).toEqual(expect.arrayContaining(['Application', 'Help', 'Tasks', 'Installed packs', 'Assistant']));
    expect(find('')).toHaveLength(6);
  });
});
