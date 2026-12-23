// The settings a pack declares, on their page: by the form it brings, or from what it declares while it brings none
import { afterEach, expect, it, vi } from 'vitest';
import { defineComponent, h, onUnmounted } from 'vue';
import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { openSettings } from '@apackdev/sdk/fe';
import { byRole, fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { fePacks } from '@/runtime/packs';
import { arrived } from '../../transport/main-process.ts';
import { openSettingsWindow, settingsOf, textSettings, type SettingsWindow } from './settings-window.ts';

const frontends = createNativeFrontendTestRegistry([], fePacks);
const declared = settingsOf(
  { packs: { first: { preferences: textSettings('First', 'name') }, second: { preferences: textSettings('Second', 'name') } } },
  { packs: { first: { preferences: { name: 'Ada' } }, second: { preferences: { name: 'Grace' } } } },
);

/** A form that says its settings on a button, and changes one, whosever it says it is */
const Form = defineComponent({
  props: ['settings'],
  emits: ['update-setting'],
  setup:
    (props, { emit }) =>
    () =>
      h(
        'button',
        { onClick: () => emit('update-setting', { path: ['name'], value: 'Edited', target: { kind: 'app' } }) },
        `Form of ${props.settings.name}`,
      ),
});

let settingsWindow: SettingsWindow;
afterEach(async () => {
  await settingsWindow.close();
  for (const id of ['first', 'second']) fePacks.unregisterPackFE(id);
});
const openPage = async (packId: string) => {
  openSettings({ kind: 'pack', packId, groupId: 'preferences' });
  await settle();
};
const asked = () => settingsWindow.backend.asked.map(({ name, args }) => [name, args]);
const forms = () =>
  [...document.querySelectorAll('button')]
    .filter(({ textContent }) => textContent!.startsWith('Form of'))
    .map(({ textContent }) => textContent);

it('draws them from what is declared while the pack brings no form, or its frontend is not loaded', async () => {
  settingsWindow = await openSettingsWindow({ settings: declared });
  await settingsWindow.draw();
  await openPage('first');
  expect((byRole('textbox', 'name') as HTMLInputElement).value).toBe('Ada');
  frontends.registerFixture({ id: 'first', settingsForms: { preferences: Form } });
  await settle();
  expect(forms()).toEqual(['Form of Ada']);
  expect(document.querySelector('section input')).toBeNull();
  fePacks.unregisterPackFE('first');
  await settle();
  expect((byRole('textbox', 'name') as HTMLInputElement).value).toBe('Ada');
});

it('changes the settings of the page, whatever a form says they are', async () => {
  settingsWindow = await openSettingsWindow({ settings: declared, packs: [{ id: 'second', settingsForms: { preferences: Form } }] });
  await settingsWindow.draw();
  await openPage('second');
  byRole('button', 'Form of Grace').click();
  await arrived();
  expect(asked()).toMatchObject([
    ['update', { target: { kind: 'pack', packId: 'second', groupId: 'preferences' }, path: ['name'], value: 'Edited' }],
  ]);
});

it.each([true, false])('goes back to its defaults once the person agrees (%s), and forgets what couldn’t be saved', async (agreed) => {
  const prompts = fakePrompts({ confirm: () => agreed });
  settingsWindow = await openSettingsWindow({ settings: declared, prompts });
  await settingsWindow.draw();
  await openPage('first');
  const name = () => byRole('textbox', 'name') as HTMLInputElement;
  name().focus();
  name().value = 'Grace';
  name().dispatchEvent(new Event('input', { bubbles: true }));
  name().blur();
  await arrived();
  settingsWindow.backend.asked[0].answer({ ok: false, failure: { kind: 'refused', message: 'Not now', problems: ['Not now'] } });
  await settle();
  expect(document.body.textContent).toContain('Not now');

  byRole('button', 'Reset to defaults').click();
  await settle();
  expect(prompts.confirmations).toMatchObject([{ title: 'Forget your changes to First?', action: 'Reset', danger: true }]);
  expect(asked().slice(1)).toEqual(agreed ? [['reset', { target: { kind: 'pack', packId: 'first', groupId: 'preferences' } }]] : []);
  if (agreed) settingsWindow.backend.asked[1].answer({ ok: true, value: undefined });
  await settle();
  expect(document.body.textContent!.includes('Not now')).toBe(!agreed);
  expect(name().value).toBe(agreed ? 'Ada' : 'Grace');
});

it('draws a form anew when its pack is built again, and leaves it when another pack comes', async () => {
  const drawn = vi.fn();
  const gone = vi.fn();
  const Counted = defineComponent({
    setup() {
      drawn();
      onUnmounted(gone);
      return () => h('p', 'A form');
    },
  });
  const registration = { id: 'first', settingsForms: { preferences: Counted } };
  settingsWindow = await openSettingsWindow({ settings: declared, packs: [registration] });
  await settingsWindow.draw();
  await openPage('first');
  const times = () => [drawn, gone].map(({ mock }) => mock.calls.length);
  frontends.registerFixture({ id: 'second', settingsForms: { preferences: Form } });
  await settle();
  expect(times()).toEqual([1, 0]);
  frontends.replaceFixture(registration);
  await settle();
  expect(times()).toEqual([2, 1]);
});
