// An owner's settings, drawn from what it declares of them: what is changed goes to that owner, what is refused is said
// beside the setting it is about, and a part its pack draws is there as long as the pack is
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h, shallowRef } from 'vue';
import type { SettingsDefinition } from '@apackdev/sdk/framework';
import type { SettingsSnapshot, SettingsTarget } from '@apackdev/sdk/types';
import { byRole, fakePrompts, fakeSettings, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';

vi.mock('@/runtime/settings', () => ({ useWindowSettingsSnapshot: () => snapshot, settingsPort: { reset: () => settings.reset(target) } }));
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: { declared: () => ({ native: [{ id: 'notes' }], packs: [] }), status: () => 'ready', subscribe: () => () => {} },
}));

import { fePacks } from '@/runtime/packs';
import SettingsEditor from '@/views/settings/canvas/components/SettingsEditor.vue';
import SettingsForm from '@/views/settings/SettingsForm.vue';

const target: SettingsTarget = { kind: 'feature', featureRef: 'notes/notes' };
const notes: SettingsDefinition = {
  schema: {
    type: 'object',
    required: ['side', 'limit'],
    properties: {
      side: { type: 'string', enum: ['left', 'right'], title: 'Panel position', 'x-control': 'segmented' },
      limit: { type: 'number', title: 'Notes at once' },
    },
  },
  layout: [{ title: 'Panel', fields: ['side'] }, { component: './import.vue' }],
  defaults: { side: 'left', limit: 5 },
};
const app: SettingsDefinition = {
  schema: {
    type: 'object',
    properties: { appearance: { type: 'string', enum: ['dark', 'light'] }, projects: { type: 'array', items: { type: 'string' } } },
  },
  defaults: { appearance: 'dark', projects: [] },
};
const snapshot = shallowRef({
  catalog: { revision: 0, app, packs: {}, features: { 'notes/notes': notes }, dependencies: {} },
} as unknown as SettingsSnapshot);

const packs = createNativeFrontendTestRegistry([], fePacks);
const ImportPart = defineComponent({ setup: () => () => h('button', 'Import notes…') });

let settings: ReturnType<typeof fakeSettings>;
let stopHost: () => void;
beforeEach(() => {
  settings = fakeSettings({ app: app.defaults, features: { 'notes/notes': { side: 'left', limit: 5 } } });
  stopHost = startFeTestRuntime({ settings, prompts: fakePrompts({ confirm: () => true }) });
});
afterEach(() => {
  unmountAll();
  stopHost();
  fePacks.unregisterPackFE('notes');
});

const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const words = () => document.body.textContent;
/** Writes a number and leaves the field, which saves it */
async function write(name: string, value: string) {
  const field = byRole('spinbutton', name) as HTMLInputElement;
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
  await settle();
}

it('saves what is changed for the owner it is drawn for, in the order its layout has', async () => {
  await mount(SettingsForm, { target });
  await click('radio', 'Right');
  await write('Notes at once', '9');
  expect(settings.updates).toEqual([
    { target, path: ['side'], value: 'right' },
    { target, path: ['limit'], value: 9 },
  ]);
  expect(words()!.indexOf('Panel')).toBeLessThan(words()!.indexOf('Notes at once'));
});

it('says a refusal beside its setting, without the words that say which setting', async () => {
  settings.answer({ status: 'refused', problems: ['features/notes/notes limit: must be <= 100', 'The backend is gone'] });
  await mount(SettingsForm, { target });
  await write('Notes at once', '900');
  const field = byRole('spinbutton', 'Notes at once');
  expect(field.getAttribute('aria-invalid')).toBe('true');
  const said = field.getAttribute('aria-describedby')!.split(' ');
  expect(said.map((id) => document.getElementById(id)?.textContent)).toEqual(['must be <= 100; The backend is gone']);
});

it('draws only the fields it is asked for', async () => {
  await mount(SettingsForm, { target: { kind: 'app' }, fields: ['appearance'] });
  expect(byRole('combobox', 'Appearance')).toBeDefined();
  expect(words()).not.toContain('Projects');
});

it('has the part a pack draws for as long as the pack is there', async () => {
  await mount(SettingsForm, { target });
  expect(words()).not.toContain('Import notes…');
  packs.registerFixture({ id: 'notes', features: { notes: { settingsParts: { './import.vue': ImportPart } } } });
  await settle();
  expect(byRole('button', 'Import notes…')).toBeDefined();
  fePacks.unregisterPackFE('notes');
  await settle();
  expect(words()).not.toContain('Import notes…');
});

it('goes back to its defaults, and forgets what couldn’t be saved', async () => {
  await mount(SettingsEditor, { target, title: 'Notes' });
  settings.answer({ status: 'refused', problems: ['Not now'] });
  await write('Notes at once', '900');
  expect(words()).toContain('Not now');

  settings.answer({ status: 'saved' });
  await click('button', 'Reset to defaults');
  expect(settings.resets).toEqual([{ target }]);
  expect(words()).not.toContain('Not now');
});
