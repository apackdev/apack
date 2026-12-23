// What was typed last in a settings form is saved when its form closes at once, into the part it belongs to. The page
// as the window draws it, over the settings runtime: closed whole, a form's own parent is disposed before the form is.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, reactive, ref, type App } from 'vue';
import type { SettingsSnapshot } from '@apackdev/sdk/types';

const view = vi.hoisted(() => ({ state: {} as { data: Record<string, unknown> } }));
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: {
    declared: () => ({ native: [{ id: 'first' }, { id: 'second' }], packs: [] }),
    status: () => 'ready',
    subscribe: () => () => {},
  },
}));
vi.mock('@apackdev/host/fe', async (original) => ({
  ...(await original<object>()),
  useHostState: () => ({ state: ref(view.state), send: vi.fn() }),
}));
vi.mock('vue-arrange', () => ({
  ArrangeableList: defineComponent({
    inheritAttrs: false,
    props: ['list'],
    setup:
      (props, { slots }) =>
      () =>
        h(
          'div',
          (props.list as object[]).map((item) => slots.default?.({ item })),
        ),
  }),
}));

import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { useSettingsDraft } from '@apackdev/sdk/fe';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import { fePacks } from '@/runtime/packs';
import { settingsPort, windowSettings } from '@/runtime/settings';
import SettingsPage from '@/views/settings/canvas/index.vue';
import { arrived, mainProcess } from '../../transport/main-process.ts';

const main = mainProcess();
Object.assign(window, { electronAPI: main.bridge });

const definition = { schema: { type: 'object' as const }, defaults: {} };
const STORED = {
  personal: { name: 'Stored' },
  projects: [{ name: 'Stored', directories: ['/one'], color: 'blue' }],
  hotkeys: { switchSurfaceUp: { key: 'k', modifiers: ['cmd'] } },
  cliPaths: { git: '/stored' },
  name: 'Stored',
};
const SNAPSHOT: SettingsSnapshot = {
  runId: 'closing',
  revision: 0,
  status: 'ready',
  values: {
    app: { appearance: 'dark', projects: STORED.projects, personal: STORED.personal, hotkeys: STORED.hotkeys },
    packs: { first: { preferences: { name: STORED.name } }, second: { preferences: { name: STORED.name } } },
    features: { 'default-setup/code': { cliPaths: STORED.cliPaths } },
  },
  catalog: {
    revision: 0,
    app: definition,
    packs: { first: { preferences: definition }, second: { preferences: definition } },
    features: { 'default-setup/code': definition },
    dependencies: { first: [], second: [], 'default-setup': [] },
  },
};

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};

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

let app: App | undefined;
let page: HTMLElement;
let backend: ReturnType<typeof main.connect>;

beforeEach(async () => {
  startFeTestRuntime({ settings: settingsPort, stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  const fixtures = createNativeFrontendTestRegistry([], fePacks);
  for (const id of ['first', 'second']) fixtures.registerFixture({ id, settingsForms: { preferences: PackForm } });
  backend = main.connect();
  const ready = windowSettings.connect();
  await arrived();
  backend.show('host/settings snapshot', { ok: true, value: { snapshot: SNAPSHOT }, commit: 0 });
  await ready;
});
afterEach(async () => {
  app?.unmount();
  app = undefined;
  vi.useRealTimers();
  for (const id of ['first', 'second']) fePacks.unregisterPackFE(id);
  windowSettings.disconnect();
  stopFeTestRuntime();
  backend.end();
  await arrived();
});

/** Where each form is, the field typed in, and what its save has to be */
const FORMS = {
  personal: {
    tab: 'general',
    section: 'personal',
    field: '#name',
    into: { target: { kind: 'app' }, path: ['personal'], value: expect.objectContaining({ name: 'Typed last' }) },
  },
  projects: {
    tab: 'general',
    section: 'projects',
    field: '[placeholder="Project name"]',
    into: { target: { kind: 'app' }, path: ['projects'], value: [expect.objectContaining({ name: 'Typed last' })] },
  },
  'CLI providers': {
    tab: 'general',
    section: 'secrets',
    field: '[aria-label="Git path"]',
    into: { target: { kind: 'feature', featureRef: 'default-setup/code' }, path: ['cliPaths'], value: { git: 'Typed last' } },
  },
  "pack's own": {
    tab: 'packs',
    section: 'first/preferences',
    field: '[aria-label="Pack name"]',
    into: { target: { kind: 'pack', packId: 'first', groupId: 'preferences' }, path: ['name'], value: 'Typed last' },
  },
} as const;

/** The ways out of a form, each drawn at once as the page draws it */
const LEAVING = {
  'another section is opened': ({ tab, section }: (typeof FORMS)[keyof typeof FORMS]) => {
    if (tab === 'packs') [...page.querySelectorAll('button')].find((button) => button.textContent?.includes('second/preferences'))!.click();
    else view.state.data.generalNavItem = section === 'personal' ? 'projects' : 'personal';
  },
  'another tab is opened': ({ tab }: (typeof FORMS)[keyof typeof FORMS]) => {
    view.state.data.activeTab = tab === 'packs' ? 'general' : 'packs';
  },
  'another surface is opened': () => {
    app!.unmount();
    app = undefined;
  },
};

const cases = (Object.keys(FORMS) as (keyof typeof FORMS)[]).flatMap((form) =>
  (Object.keys(LEAVING) as (keyof typeof LEAVING)[]).map((leaving) => [form, leaving] as const),
);

it.each(cases)('saves what was typed last in the %s form when %s', async (name, leaving) => {
  vi.useFakeTimers();
  const form = FORMS[name];
  view.state = reactive({ data: { activeTab: form.tab, generalNavItem: form.tab === 'general' ? form.section : 'personal', secrets: [] } });
  page = document.createElement('div');
  app = createApp(SettingsPage);
  app.mount(page);
  await nextTick();
  const field = page.querySelector<HTMLInputElement>(form.field)!;
  field.value = 'Typed last';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  await Promise.resolve();
  expect(backend.asked).toEqual([]);

  LEAVING[leaving](form);
  await nextTick();
  expect([...page.querySelectorAll(form.field)]).not.toContain(field);
  // One save, over what is stored: the backend refuses one that names anything else
  const condition = { runId: 'closing', expected: { exists: true, value: STORED[form.into.path[0]] } };
  await vi.advanceTimersByTimeAsync(1000);
  expect(backend.asked.map(({ to, name, args }) => [to, name, args])).toEqual([['host/settings', 'update', { ...form.into, condition }]]);
});
