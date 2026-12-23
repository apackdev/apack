// What was typed last in a settings form is saved when its form closes at once, into the part it belongs to. The surface
// as the window draws it, over the settings runtime: closed whole, a form's own parent is disposed before the form is.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { openSettings, useSettingsDraft } from '@apackdev/sdk/fe';
import type { SettingsTarget } from '@apackdev/sdk/types';
import { byRole, unmountAll } from '@apackdev/sdk/testing/fe';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import { openSettingsWindow, settingsOf, textSettings, type SettingsWindow } from './settings-window.ts';

const STORED = {
  projects: [{ name: 'Stored', directories: ['/one'], color: 'blue' }],
  cliPaths: { git: '/stored' },
  name: 'Stored',
};
const SETTINGS = settingsOf(
  {
    packs: { first: { preferences: textSettings('First', 'name') } },
    features: { 'default-setup/code': { schema: { type: 'object' }, defaults: {} } },
  },
  {
    app: { projects: STORED.projects, personal: { name: STORED.name } },
    packs: { first: { preferences: { name: STORED.name } } },
    features: { 'default-setup/code': { cliPaths: STORED.cliPaths } },
  },
);

/** A pack's own form, written as the guides have it */
const PackForm = defineComponent({
  props: ['settings'],
  emits: ['update-setting'],
  setup(props, { emit }) {
    const name = useSettingsDraft(() => props.settings.name as string);
    const { debounced } = useDebouncedSave(() => emit('update-setting', { path: ['name'], value: name.value }));
    return () =>
      h('input', {
        'aria-label': 'Pack name',
        value: name.value,
        onInput: (event: Event) => {
          name.value = (event.target as HTMLInputElement).value;
          debounced();
        },
      });
  },
});

let settingsWindow: SettingsWindow;
beforeEach(async () => {
  settingsWindow = await openSettingsWindow({ settings: SETTINGS, packs: [{ id: 'first', settingsForms: { preferences: PackForm } }] });
});
afterEach(async () => {
  vi.useRealTimers();
  await settingsWindow.close();
});

type OwnersPage = Exclude<SettingsTarget, { kind: 'app' }>;
const app = { kind: 'app' };
const first: OwnersPage = { kind: 'pack', packId: 'first', groupId: 'preferences' };
/** Where each form is, the field typed in, and what its save has to be: over what is stored, or the backend refuses it */
const FORMS = {
  'personal': {
    page: 'personal' as const,
    field: 'Full name',
    save: { target: app, path: ['personal', 'name'], value: 'Typed last' },
    over: STORED.name,
  },
  'projects': {
    page: 'projects' as const,
    field: 'Project name',
    save: { target: app, path: ['projects'], value: [{ ...STORED.projects[0], name: 'Typed last' }] },
    over: STORED.projects,
  },
  'tools': {
    page: 'providers' as const,
    field: 'Git',
    save: { target: { kind: 'feature', featureRef: 'default-setup/code' }, path: ['cliPaths'], value: { git: 'Typed last' } },
    over: STORED.cliPaths,
  },
  "pack's own": {
    page: first,
    field: 'Pack name',
    save: { target: first, path: ['name'], value: 'Typed last' },
    over: STORED.name,
  },
};

/** The ways out of a form, each drawn at once as the surface draws it */
const LEAVING = {
  'another page is opened': () => openSettings('json'),
  'a search is begun': () => {
    const search = byRole('searchbox', 'Search settings') as HTMLInputElement;
    search.value = 'zeppelin';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  },
  'another surface is opened': unmountAll,
};

const cases = (Object.keys(FORMS) as (keyof typeof FORMS)[]).flatMap((form) =>
  (Object.keys(LEAVING) as (keyof typeof LEAVING)[]).map((leaving) => [form, leaving] as const),
);

it.each(cases)('saves what was typed last in the %s form when %s', async (name, leaving) => {
  const { page, field: label, save, over } = FORMS[name];
  openSettings(page);
  await settingsWindow.draw();
  vi.useFakeTimers();
  const field = byRole('textbox', label) as HTMLInputElement;
  field.value = 'Typed last';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  const { asked } = settingsWindow.backend;
  expect(asked).toEqual([]);

  LEAVING[leaving]();
  await nextTick();
  expect(field.isConnected).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  const condition = { runId: SETTINGS.runId, expected: { exists: true, value: over } };
  expect(asked.map(({ to, name, args }) => [to, name, args])).toEqual([['host/settings', 'update', { ...save, condition }]]);
});
