// What Settings asks before it takes something away, and what it says of what it could not do
import '../../../../apack-ui/tests/_support/browser.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { fakePrompts, startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { byRole, mount, settle, unmountAll } from '../../../../apack-ui/tests/_support/mount.ts';

const { send, resetSettings, changeSecrets } = vi.hoisted(() => ({
  send: vi.fn(),
  resetSettings: vi.fn(),
  changeSecrets: vi.fn(async () => {}),
}));
const work = { id: 'k1', provider: 'anthropic', label: 'Work', selected: true, last4: '1234', createdAt: '2026-01-01' };
vi.mock('@apackdev/host/fe', async (original) => ({
  ...(await original<object>()),
  useHostState: () => ({ state: ref({ at: 'idle', data: { secrets: [work], secretsStatus: null, resetting: false } }), send }),
}));
vi.mock('@/runtime/settings', () => ({ useWindowSettingsSnapshot: () => ref({ runId: 'run' }), settingsPort: {} }));
vi.mock('@/transport/secrets', () => ({ changeSecrets }));
vi.mock('@/views/settings/save', () => ({
  useSettingsSaveStatus: () => ({ saveStatus: ref('idle'), problems: ref([]), updateSettings: vi.fn(), resetSettings }),
}));
vi.mock('@/views/settings/canvas/components/GeneralSettings/CliProviders.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/settings/canvas/components/GeneralSettings/Hotkeys.vue', () => ({ default: { render: () => null } }));
vi.mock('vue-arrange', () => ({
  ArrangeableList: defineComponent({
    inheritAttrs: false,
    props: ['list'],
    setup:
      (props, { slots }) =>
      () =>
        (props.list as object[]).map((item) => slots.default?.({ item })),
  }),
}));

const { default: Application } = await import('@/views/settings/canvas/components/GeneralSettings/App.vue');
const { default: Projects } = await import('@/views/settings/canvas/components/GeneralSettings/Projects.vue');
const { default: Secrets } = await import('@/views/settings/canvas/components/GeneralSettings/Secrets.vue');
const { default: SettingsEditor } = await import('@/views/settings/canvas/components/SettingsEditor.vue');

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let agrees: boolean;
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  prompts = fakePrompts({ confirm: () => agrees });
  stopHost = startFeTestRuntime({ prompts });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};

const projects = [
  { name: 'Site', directories: ['/work/site'], color: 'blue' },
  { name: 'App', directories: ['/work/app'], color: 'red' },
];

describe.each([true, false])('when the person answers %s', (agreed) => {
  beforeEach(() => {
    agrees = agreed;
  });
  const times = agreed ? 1 : 0;

  it('resets the app', async () => {
    await mount(Application, {});
    await click('Reset app…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Erase everything', danger: true }]);
    expect(send).toHaveBeenCalledTimes(times);
    if (agreed) expect(send).toHaveBeenCalledWith({ type: 'APP.RESET' });
  });

  it('forgets what the windows remember of their layout', async () => {
    localStorage.setItem('kept', 'yes');
    await mount(Application, {});
    await click('Clear cache…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Clear', danger: true }]);
    expect(localStorage.getItem('kept')).toBe(agreed ? null : 'yes');
    expect(prompts.notices).toMatchObject(agreed ? [{ kind: 'success', title: 'App cache cleared' }] : []);
    localStorage.clear();
  });

  it('forgets the changes to one feature’s settings', async () => {
    const target = { kind: 'feature', featureRef: 'notes/notes' };
    await mount(SettingsEditor, { target, title: 'Notes', value: {} });
    await click('Reset to defaults');
    expect(prompts.confirmations).toMatchObject([{ title: 'Forget your changes to Notes?', action: 'Reset', danger: true }]);
    expect(resetSettings.mock.calls).toEqual(agreed ? [[target]] : []);
  });

  it('deletes an API key', async () => {
    await mount(Secrets, {});
    await click('Delete key');
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete the key “Work”?', action: 'Delete', danger: true }]);
    expect(changeSecrets.mock.calls).toEqual(agreed ? [['delete', { id: 'k1' }]] : []);
  });

  it('removes a project, though another window saved the list while the question was open', async () => {
    const saved = vi.fn();
    const settings = ref(projects);
    await mount({ setup: () => () => h(Projects, { settings: settings.value, 'onUpdate-setting': saved }) });
    prompts.confirm = async (confirmation) => {
      prompts.confirmations.push(confirmation);
      settings.value = [{ name: 'New', directories: ['/work/new'], color: 'green' }, ...projects];
      await settle();
      return agrees;
    };
    document.querySelectorAll<HTMLElement>('[title="Remove project"]')[1].click();
    await settle();
    expect(prompts.confirmations).toMatchObject([{ title: 'Remove “App” and all its directories?', action: 'Remove', danger: true }]);
    const names = saved.mock.calls.map(([update]) => (update.value as { name: string }[]).map((each) => each.name));
    expect(names).toEqual(agreed ? [['New', 'Site']] : []);
  });
});

it.each([
  ['another project', () => byRole('button', 'Add Project')],
  ['a project', () => document.querySelectorAll<HTMLElement>('[title="Add directory"]')[0]],
])('says that a directory is in a project already when it is added to %s', async (_to, button) => {
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: { fileUtils: { selectDirectory: async () => '/work/app' } },
  });
  const saved = vi.fn();
  await mount(Projects, { settings: projects, 'onUpdate-setting': saved });
  button().click();
  await settle();
  expect(prompts.notices).toMatchObject([{ kind: 'warning', title: 'This directory is already added to a project' }]);
  expect(saved).not.toHaveBeenCalled();
});
