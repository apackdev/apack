import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, onUnmounted, ref, shallowRef, type App } from 'vue';
import type { SettingsSnapshot } from '@apackdev/sdk/types';

const { update, reset, send } = vi.hoisted(() => ({ update: vi.fn(), reset: vi.fn(), send: vi.fn() }));
vi.mock('@apackdev/host/fe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/fe')>()),
  useHostState: () => ({ send }),
}));
vi.mock('@/views/settings/save', () => ({
  useSettingsSaveStatus: () => ({
    saveStatus: ref('idle'),
    problems: ref([]),
    updateSettings: update,
    resetSettings: reset,
  }),
}));
vi.mock('@/runtime/settings', () => ({ useWindowSettingsSnapshot: () => snapshot }));
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: {
    declared: () => ({ native: [{ id: 'first' }, { id: 'second' }], packs: [] }),
    status: () => 'ready',
    subscribe: () => () => {},
  },
}));
import { fePacks } from '@/runtime/packs';
import PacksTab from '@/views/settings/canvas/tabs/PacksTab.vue';
const fixtures = createNativeFrontendTestRegistry([], fePacks);

const definition = { title: 'Preferences', schema: { type: 'object' }, defaults: { name: 'Default' } };
const snapshot = shallowRef<SettingsSnapshot>({
  runId: 'forms',
  revision: 0,
  status: 'ready',
  values: {
    app: { appearance: 'dark', hotkeys: {}, personal: {}, projects: [] },
    packs: { first: { preferences: { name: 'First' } }, second: { preferences: { name: 'Second' } } },
    features: {},
  },
  catalog: {
    revision: 0,
    app: { schema: { type: 'object' }, defaults: {} },
    packs: { first: { preferences: definition }, second: { preferences: definition } },
    features: {},
    dependencies: {},
  },
});
let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  fePacks.unregisterPackFE('first');
  fePacks.unregisterPackFE('second');
  vi.clearAllMocks();
});
function render() {
  const el = document.createElement('div');
  app = createApp(PacksTab);
  app.mount(el);
  return el;
}
const form = defineComponent({
  props: ['settings'],
  emits: ['update-setting'],
  setup(props, { emit }) {
    return () =>
      h(
        'button',
        {
          'data-form': '',
          onClick: () =>
            emit('update-setting', {
              path: ['name'],
              value: 'Edited',
              target: { kind: 'app' },
            }),
        },
        props.settings.name,
      );
  },
});

it('keeps inactive declarations editable in JSON and reacts to form registration and unload', async () => {
  const el = render();
  expect(el.textContent).toContain('first/preferences');
  expect(el.textContent).toContain('second/preferences');
  expect(el.textContent).toContain('Edit in JSON');
  const json = [...el.querySelectorAll('button')].find((button) => button.textContent === 'Edit in JSON')!;
  json.click();
  expect(send.mock.calls.map(([event]) => event)).toEqual([
    { type: 'TAB.SELECT', tab: 'general' },
    { type: 'GENERAL_NAV.SELECT', item: 'json' },
  ]);
  fixtures.registerFixture({ id: 'first', settingsForms: { preferences: form } });
  await nextTick();
  expect(el.querySelector('[data-form]')?.textContent).toBe('First');
  fePacks.unregisterPackFE('first');
  await nextTick();
  expect(el.querySelector('[data-form]')).toBeNull();
  expect(el.textContent).toContain('Edit in JSON');
});

it('uses the selected qualified owner even when a form emits a different target', async () => {
  fixtures.registerFixture({ id: 'first', settingsForms: { preferences: form } });
  fixtures.registerFixture({ id: 'second', settingsForms: { preferences: form } });
  const el = render();
  [...el.querySelectorAll('button')].find((button) => button.textContent?.includes('second/preferences'))!.click();
  await nextTick();
  expect(el.querySelector('[data-form]')?.textContent).toBe('Second');
  el.querySelector<HTMLButtonElement>('[data-form]')!.click();
  expect(update).toHaveBeenCalledWith({
    target: { kind: 'pack', packId: 'second', groupId: 'preferences' },
    path: ['name'],
    value: 'Edited',
    condition: undefined,
  });
});

it("mounts a form again when its pack's frontend is replaced, and leaves it when another pack's loads", async () => {
  const mounted = vi.fn();
  const disposed = vi.fn();
  const CachedForm = defineComponent({
    setup() {
      mounted();
      onUnmounted(disposed);
      return () => h('button', 'A form');
    },
  });
  const registration = { id: 'first', settingsForms: { preferences: CachedForm } };
  const times = () => [mounted, disposed].map(({ mock }) => mock.calls.length);
  fixtures.registerFixture(registration);
  render();
  fixtures.registerFixture({ id: 'second', settingsForms: { preferences: form } });
  await nextTick();
  expect(times()).toEqual([1, 0]);
  fixtures.replaceFixture(registration);
  await nextTick();
  expect(times()).toEqual([2, 1]);
});
