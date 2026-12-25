// The pages of Settings: the app's own and one for each feature and group a pack declares settings of. One is opened from
// anywhere in the app by its name or by whose settings it shows, and what stands beside it in the list goes with it.
import { afterEach, expect, it } from 'vitest';
import { h } from 'vue';
import { state } from '@apackdev/state';
import { openHelp, openSettings, type PackFERegistration } from '@apackdev/sdk/fe';
import type { SettingsDefinition } from '@apackdev/sdk/framework';
import { byRole, press, settle } from '@apackdev/sdk/testing/fe';
import { openSettingsWindow, settingsOf, textSettings, type SettingsWindow } from './settings-window.ts';

const declared = {
  features: { 'first/tasks': textSettings('Tasks', 'Order'), 'first/notes': textSettings('Notes'), 'second/notes': textSettings('Notes') },
  packs: { first: { assistant: textSettings('Assistant', 'Greeting') } },
};
const first: PackFERegistration = {
  id: 'first',
  features: { tasks: { surface: { label: 'Tasks', icon: {}, state: state<Record<string, never>, never>()({}), canvas: {} } } },
};

let settingsWindow: SettingsWindow;
afterEach(() => settingsWindow.close());

const list = () => document.querySelector<HTMLElement>('[data-testid="settings-pages"]')!;
const rows = () => [...list().querySelectorAll('button')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim()).filter(Boolean);
const openPage = () => ({
  heading: document.querySelector('h2')?.textContent,
  current: list().querySelector('[aria-current]')?.textContent?.trim(),
});

it('lists the app’s pages and one for all that a pack declares settings of, and says whose two of one title are', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf(declared) });
  await settingsWindow.draw();
  const own = ['Application', 'Shortcuts', 'Providers', 'Projects', 'Personal', 'Your data', 'JSON', 'Help'];
  expect(rows()).toEqual([...own, 'Tasks', 'Notes first', 'Notes second', 'Installed packs', 'Assistant']);
});

it('lists a feature with the icon of its surface, or without one with the icon it names for its settings', async () => {
  const icon = (name: string) => () => h('svg', { 'data-icon': name });
  const surface = { label: 'Tasks', icon: icon('surface'), state: state<Record<string, never>, never>()({}), canvas: {} };
  settingsWindow = await openSettingsWindow({
    settings: settingsOf(declared),
    packs: [{ id: 'first', features: { tasks: { surface }, notes: { settingsIcon: icon('settings') } } }],
  });
  await settingsWindow.draw();
  const iconOf = (title: string) => byRole('button', title).querySelector<SVGElement>('svg');
  expect(iconOf('Tasks')?.dataset.icon).toBe('surface');
  expect(iconOf('Notes first')?.dataset.icon).toBe('settings');
  // A pack that names none for a feature has the app's own there
  expect(iconOf('Notes second')?.classList).toContain('lucide-puzzle-icon');
});

it('says under the title of a feature’s page what its pack says of the feature', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf(declared) });
  openSettings({ kind: 'feature', featureRef: 'first/tasks' });
  await settingsWindow.draw();
  expect(document.querySelector('section > p')?.textContent).toBe('What Tasks is for');
});

it('lists no page of settings that a feature keeps by itself, unless the pack draws them', async () => {
  const kept: SettingsDefinition = {
    title: 'Colors',
    schema: { type: 'object', properties: { colors: { type: 'object', readOnly: true } } },
    defaults: { colors: {} },
  };
  const drawn: SettingsDefinition = { ...kept, title: 'Tags', layout: [{ component: './TagList.vue' }] };
  settingsWindow = await openSettingsWindow({ settings: settingsOf({ features: { 'first/colors': kept, 'first/tags': drawn } }) });
  await settingsWindow.draw();
  expect(rows().slice(-2)).toEqual(['Tags', 'Installed packs']);
  expect(rows()).not.toContain('Colors');
});

it.each([
  ['a page of the app', () => openSettings('projects'), 'Projects'],
  ['a feature’s settings', () => openSettings({ kind: 'feature', featureRef: 'first/tasks' }), 'Tasks'],
  ['the settings of a pack’s group', () => openSettings({ kind: 'pack', packId: 'first', groupId: 'assistant' }), 'Assistant'],
  ['the guides', () => openHelp(), 'Help'],
])('opens %s from anywhere, over a search', async (_name, open, title) => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf(declared) });
  await settingsWindow.draw();
  const search = byRole('searchbox', 'Search settings') as HTMLInputElement;
  search.value = 'greeting';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  expect(openPage().current).toBeUndefined();

  open();
  await settle();
  expect(openPage()).toEqual({ heading: title, current: title });
  expect(search.value).toBe('');
});

it('opens the first page while the pack of the one that is asked for is not there', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf() });
  openSettings({ kind: 'feature', featureRef: 'first/tasks' });
  await settingsWindow.draw();
  expect(openPage().heading).toBe('Application');
  await settingsWindow.showSettings(settingsOf(declared));
  expect(openPage().heading).toBe('Tasks');
});

it('has the guides to read while there are no settings, and says so of the rest', async () => {
  settingsWindow = await openSettingsWindow();
  await settingsWindow.draw();
  expect(document.body.textContent).toContain('Loading the settings');
  openHelp();
  await settle();
  expect(byRole('searchbox', 'Search help')).toBeDefined();
});

it('says why there are no settings while the backend is away', async () => {
  settingsWindow = await openSettingsWindow();
  await settingsWindow.draw();
  settingsWindow.disconnect();
  await settle();
  const said = document.querySelector('[role=alert]')!;
  expect(said.textContent).toMatch(/Couldn't load the settings.*isn't connected/);
  expect(said.querySelector('button')).toBeNull();
});

it('goes from page to page with the arrows, also from what stands beside one', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf(declared), packs: [first] });
  await settingsWindow.draw();
  byRole('button', 'Help').focus();
  await press('ArrowDown');
  expect(document.activeElement).toBe(byRole('button', 'Tasks'));
  byRole('button', 'Hide Tasks from the toolbar').focus();
  await press('ArrowUp');
  expect(document.activeElement).toBe(byRole('button', 'Help'));
});

it('takes a feature’s surface out of the toolbar beside its page', async () => {
  settingsWindow = await openSettingsWindow({ settings: settingsOf(declared), packs: [first] });
  await settingsWindow.draw();
  byRole('button', 'Hide Tasks from the toolbar').click();
  expect(settingsWindow.askedOfShell).toEqual([{ type: 'SET_SURFACE_VISIBILITY', surface: 'first/tasks', visible: false }]);
  expect([...list().querySelectorAll('[aria-label$="toolbar"]')]).toHaveLength(1);
});
