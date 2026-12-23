// A search of all settings: those it finds are changed right there, each under the page it is on, which is a press away
import { afterEach, beforeEach, expect, it } from 'vitest';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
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
  ['a setting of the app', 'inspection', 'Application'],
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

it('says that there is nothing with these words', async () => {
  await search('zeppelin');
  expect(found()).toEqual([]);
  expect(document.body.textContent).toContain('Nothing is called “zeppelin”');
});
