// The window's own frame, and what it draws whichever surface is open. Its layout is mocked, as is `@/main`, which is
// the window's boot: what a surface draws is not this file's
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, type App } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, provideHostState } from '@apackdev/host/fe';
import WebApp from '@/views/WebApp.vue';

const surface = vi.hoisted(() => ({ id: 'fixture/chat', label: 'Chat' }));
/** Whether that surface's feature has settings of its own */
const settings = vi.hoisted(() => ({ areThere: true }));
vi.mock('@/main', () => ({
  applicationState: {
    send: () => {},
    surface: () => surface,
    surfaces: () => [surface],
    system: { read: () => undefined, subscribe: () => () => {} },
  },
}));
vi.mock('@/views/layout/surface-navigation', async () => {
  const { shallowRef } = await import('vue');
  return { useSurfaceNavigation: () => shallowRef([surface]) };
});
vi.mock('@/views/layout/useSurfaceTrail', async () => {
  const { shallowRef } = await import('vue');
  return { useSurfaceTrail: () => shallowRef({ crumbs: [], menuItems: [] }) };
});
vi.mock('@/runtime/settings', () => ({ useHasSettings: () => (ref: string) => settings.areThere && ref === 'fixture/chat' }));
vi.mock('@/views/settings/contextual-help', () => ({ useContextualHelp: () => ({ hasHelp: () => false, openFeatureHelp: () => {} }) }));
vi.mock('@/views/layout/Toolbar.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/layout/CanvasArea.vue', async () => {
  const { h } = await import('vue');
  const rows = ({ menuItems }: { menuItems: { label: string }[] }) => menuItems.map(({ label }) => h('li', label));
  return { default: { props: ['menuItems'], render: (canvas: Parameters<typeof rows>[0]) => h('ul', rows(canvas)) } };
});
vi.mock('@/views/layout/SurfacePane.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/layout/InspectionPanel.vue', () => ({ default: { render: () => null } }));

const data = {
  activeSurfaceId: surface.id,
  defaultSurfaceId: surface.id,
  surfaceIds: [surface.id],
  surfaceGenerations: {},
  windowCommands: [],
  defaultToggles: { canvas: false },
  panelSizes: { canvasHeight: 50, inspectionWidth: 0, chatMaximized: false },
};
const shellInUse = state<{ data: typeof data; states: { running: object } }, never>()({
  data,
  initial: 'running',
  states: { running: {} },
});

let app: App;
let sys: ReturnType<typeof system>;

function open() {
  sys = system({ side: 'window' });
  sys.start(HOST.application, shellInUse);
  app = createApp(WebApp);
  provideHostState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
}
afterEach(() => {
  app.unmount();
  sys.stop();
  document.body.replaceChildren();
});

it.each([true, false])('leads to the settings of the surface that is open when it has some: %s', (areThere) => {
  settings.areThere = areThere;
  open();
  const rows = [...document.querySelectorAll('li')].map((row) => row.textContent);
  expect(rows).toEqual(['Pop out', ...(areThere ? ['Settings'] : []), 'Canvas']);
});
