// What was typed last in a settings form is saved when its form closes at once, into the part it belongs to. The page
// as the window draws it, over the settings runtime: closed whole, a form's own parent is disposed before the form is.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, reactive, ref, type App } from 'vue';
import type { SettingsSnapshot } from '@apackdev/sdk/types';
import type { Message } from '@apackdev/sdk/events';

const { controlCall, linkSend, view } = vi.hoisted(() => ({
  controlCall: vi.fn(async (method: string, _args?: unknown) =>
    method === 'settings.openHost' ? { credential: 'host-access' } : undefined,
  ),
  linkSend: vi.fn(async (_message: Message) => {}),
  view: { state: {} as { data: Record<string, unknown> } },
}));
vi.mock('@/transport', () => ({ windowTransport: { linkSend, controlCall, tryControlCall: controlCall } }));
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: {
    getSnapshot: () => ({ native: [{ id: 'first' }, { id: 'second' }], packs: [] }),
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
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { useSettingsDraft } from '@apackdev/sdk/fe';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import { fePacks } from '@/runtime/packs';
import { connectWindowSettings, disconnectWindowSettings, settingsPort, windowSettings } from '@/runtime/settings';
import SettingsPage from '@/views/settings/canvas/index.vue';

const definition = { schema: { type: 'object' as const }, defaults: {} };
const STORED = {
  personal: { name: 'Stored' },
  projects: [{ name: 'Stored', directories: ['/one'], color: 'blue' }],
  hotkeys: { custom: [{ id: 'one', eventName: 'STORED', key: 'k', modifiers: ['cmd' as const] }] },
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

beforeEach(async () => {
  startFeTestRuntime({ settings: settingsPort, stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  const fixtures = createNativeFrontendTestRegistry([], fePacks);
  for (const id of ['first', 'second']) fixtures.registerFixture({ id, settingsForms: { preferences: PackForm } });
  const ready = connectWindowSettings();
  await vi.waitFor(() => expect(linkSend).toHaveBeenCalled());
  windowSettings.receive({
    to: 'host/settings',
    answering: linkSend.mock.calls.at(-1)![0].call,
    event: { type: 'ASK_ANSWERED', asked: 'GET_SETTINGS', answer: { snapshot: SNAPSHOT } },
  });
  await ready;
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.useRealTimers();
  for (const id of ['first', 'second']) fePacks.unregisterPackFE(id);
  disconnectWindowSettings();
  stopFeTestRuntime();
  vi.clearAllMocks();
});

const saved = () =>
  controlCall.mock.calls.flatMap(([method, args]) =>
    method === 'settings.mutate' ? [(args as { event: Record<string, unknown> }).event] : [],
  );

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
  hotkeys: {
    tab: 'general',
    section: 'application',
    field: '[aria-label="Event name"]',
    into: { target: { kind: 'app' }, path: ['hotkeys'], value: { custom: [expect.objectContaining({ eventName: 'Typed last' })] } },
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
  expect(saved()).toEqual([]);

  LEAVING[leaving](form);
  await nextTick();
  expect([...page.querySelectorAll(form.field)]).not.toContain(field);
  // One save, over what is stored: the backend refuses one that names anything else
  const condition = { runId: 'closing', expected: { exists: true, value: STORED[form.into.path[0]] } };
  await vi.advanceTimersByTimeAsync(1000);
  expect(saved()).toEqual([{ type: 'UPDATE_SETTINGS', ...form.into, condition }]);
});
