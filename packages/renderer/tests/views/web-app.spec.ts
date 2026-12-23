// The window's own frame, and what it draws whichever surface is open. Its layout is mocked, as is `@/main`, which is
// the window's boot: what a surface draws is not this file's
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, packsMachine, provideHostState } from '@apackdev/host/fe';
import WebApp from '@/views/WebApp.vue';

const surface = vi.hoisted(() => ({ id: 'fixture/chat', label: 'Chat' }));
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
vi.mock('@/views/settings/contextual-help', () => ({ useContextualHelp: () => ({ hasHelp: () => false, openFeatureHelp: () => {} }) }));
vi.mock('@/views/layout/Toolbar.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/layout/CanvasArea.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/layout/ChatArea.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/layout/InspectionPanel.vue', () => ({ default: { render: () => null } }));

const data = {
  activeSurfaceId: surface.id,
  defaultSurfaceId: surface.id,
  surfaceIds: [surface.id],
  surfaceGenerations: {},
  defaultToggles: { canvas: false },
  panelSizes: { canvasHeight: 50, inspectionWidth: 0, chatMaximized: false },
};
/** The shell of a user who is being shown around the app, where only the chat is drawn */
const onboardingShell = state<{ data: typeof data; states: { onboarding: { states: { wizard: object } } } }, never>()({
  data,
  initial: 'onboarding',
  states: { onboarding: { initial: 'wizard', states: { wizard: {} } } },
});

let app: App;
let sys: ReturnType<typeof system>;

beforeEach(() => {
  sys = system({ side: 'window' });
  sys.start(HOST.application, onboardingShell);
  sys.start(HOST.packs, packsMachine);
  app = createApp(WebApp);
  provideHostState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  app.unmount();
  sys.stop();
  document.body.replaceChildren();
});

it('asks what a link that installs a pack asks, with no Packs surface drawn', async () => {
  sys.send({ ref: HOST.packs } as never, { type: 'UI.REVIEW_INSTALL', request: { packSlug: 'acme/memos', sourceKind: 'github' } } as never);
  await nextTick();

  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Install memos?');
});
