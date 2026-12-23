// The General settings: each form saves into its own part of the app settings
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, reactive, ref, type App } from 'vue';
import type { SettingUpdate } from '@apackdev/sdk/fe';
import GeneralTab from '@/views/settings/canvas/tabs/GeneralTab.vue';

const { updateSettings, nav } = vi.hoisted(() => ({
  updateSettings: vi.fn(async () => ({ status: 'saved' })),
  nav: { state: {} as { data: { generalNavItem: string } } },
}));

vi.mock('@/views/settings/save', () => ({ useSettingsSaveStatus: () => ({ saveStatus: ref('idle'), problems: ref([]), updateSettings }) }));
vi.mock('@apackdev/host/fe', () => ({ useHostState: () => ({ state: ref(nav.state), send: vi.fn() }) }));
vi.mock('@apackdev/sdk/fe', async (original) => ({
  ...(await original<object>()),
  useAppSettings: () => ref({ appearance: 'dark', projects: [], personal: {}, hotkeys: {} }),
}));
/** A form that saves `value` as it closes */
function form(value: string) {
  return {
    default: defineComponent({
      props: { settings: null, saveSetting: Function },
      emits: ['update-setting'],
      setup:
        (props, { emit }) =>
        () =>
          h(
            'p',
            {
              onVnodeBeforeUnmount: () => {
                const update: SettingUpdate = { path: ['at'], value };
                if (props.saveSetting) props.saveSetting(update);
                else emit('update-setting', update);
              },
            },
            value,
          ),
    }),
  };
}
vi.mock('@/views/settings/canvas/components/GeneralSettings/Projects.vue', () => form('projects form'));
vi.mock('@/views/settings/canvas/components/GeneralSettings/PersonalInfo.vue', () => form('personal form'));
vi.mock('@/views/settings/canvas/components/GeneralSettings/App.vue', () => form('application form'));
vi.mock('@/views/settings/canvas/components/GeneralSettings/Secrets.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/settings/canvas/components/GeneralSettings/SettingsJsonEditor.vue', () => ({ default: { render: () => null } }));

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.clearAllMocks();
});

it.each([
  ['projects', 'personal', ['projects', 'at']],
  ['personal', 'projects', ['personal', 'at']],
  ['application', 'secrets', ['at']],
])('saves what the %s form had pending into its own part when %s is opened', async (from, to, path) => {
  nav.state = reactive({ data: { generalNavItem: from } });
  app = createApp(GeneralTab);
  app.mount(document.createElement('div'));

  nav.state.data.generalNavItem = to;
  await nextTick();

  expect(updateSettings).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target: { kind: 'app' }, path, value: `${from} form` }));
});
