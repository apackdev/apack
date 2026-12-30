// The window's own frame, and what it draws whichever surface is open. Its layout is mocked, as is `@/main`, which is
// the window's boot: what a surface draws is not this file's
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, type App, type Component, type VNode } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, NEXT_ATTENTION_COMMAND, provideHostState } from '@apackdev/host/fe';
import { fePacks } from '@/runtime/packs';
import SurfacePopoutApp from '@/views/SurfacePopoutApp.vue';
import WebApp from '@/views/WebApp.vue';

const surface = vi.hoisted(() => ({ id: 'fixture/chat', label: 'Chat' }));
/** Whether that surface's feature has settings of its own */
const settings = vi.hoisted(() => ({ areThere: true }));
/** What the shell was sent */
const sent = vi.hoisted((): unknown[] => []);
vi.mock('@/main', () => ({
  applicationState: {
    send: (event: unknown) => sent.push(event),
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
vi.mock('@/views/layout/Toolbar.vue', async () => {
  const { h } = await import('vue');
  type Shown = { attention: { key: string; title: string }[]; nextShortcut?: string; $emit(event: string, key: string): void };
  const rows = ({ attention, nextShortcut, $emit }: Shown) =>
    attention.map(({ key, title }) => h('button', { onClick: () => $emit('openAttention', key) }, [title, ' ', nextShortcut]));
  return {
    default: { props: ['attention', 'nextShortcut'], emits: ['openAttention'], render: (toolbar: Shown) => h('div', rows(toolbar)) },
  };
});
vi.mock('@/views/layout/CanvasArea.vue', async () => {
  const { h } = await import('vue');
  const rows = ({ menuItems }: { menuItems: { label: string }[] }) => menuItems.map(({ label }) => h('li', label));
  type Shown = Parameters<typeof rows>[0] & { $slots: { default(): VNode[] } };
  return { default: { props: ['menuItems'], render: (canvas: Shown) => h('ul', [...rows(canvas), canvas.$slots.default()]) } };
});
// The header of a popped-out window, which has no canvas around it
vi.mock('@/views/layout/SurfaceHeader.vue', async () => {
  const { h } = await import('vue');
  type Shown = { menuItems: { label: string }[] };
  return { default: { props: ['menuItems'], render: ({ menuItems }: Shown) => menuItems.map(({ label }) => h('li', label)) } };
});
vi.mock('@/views/layout/SurfacePane.vue', async () => {
  const { h } = await import('vue');
  return { default: { props: ['surface', 'area'], render: ({ area }: { area: string }) => h('output', area) } };
});
vi.mock('@/views/layout/InspectionPanel.vue', () => ({ default: { render: () => null } }));

const data = {
  activeSurfaceId: surface.id,
  defaultSurfaceId: surface.id,
  surfaceIds: [surface.id],
  surfaceGenerations: {},
  windowCommands: [{ key: NEXT_ATTENTION_COMMAND, shortcut: 'cmd+j' }],
  attention: [{ key: 'fixture/chat/1', title: 'Which branch?' }],
  attentionProblems: {},
  packFrontendsLoaded: false,
  wantsDefaultSurface: false,
  pendingSurfaceId: null as string | null,
  defaultToggles: { canvas: false },
  panelSizes: { canvasHeight: 50, inspectionWidth: 0, chatMaximized: false },
};
const shellInUse = (changes: Partial<typeof data>) =>
  state<{ data: typeof data; states: { running: object } }, { type: 'BROUGHT' }>()({
    data: { ...data, ...changes },
    initial: 'running',
    states: { running: {} },
    on: { BROUGHT: () => ({ data: { pendingSurfaceId: null } }) },
  });

let app: App;
let sys: ReturnType<typeof system>;

/** The shell while somebody new is welcomed */
const shellAtFirstStart = state<
  { data: typeof data; states: { onboarding: { states: { letter: object; wizard: object } } } },
  { type: 'CLOSE' }
>()({
  data,
  initial: 'onboarding',
  states: { onboarding: { initial: 'letter', states: { letter: { on: { CLOSE: () => ({ at: 'onboarding.wizard' }) } }, wizard: {} } } },
});

function open(window: Component = WebApp, changes: Partial<typeof data> = {}, isNew = false) {
  sys = system({ side: 'window' });
  if (isNew) sys.start(HOST.application, shellAtFirstStart);
  else sys.start(HOST.application, shellInUse(changes));
  app = createApp(window);
  provideHostState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
}
afterEach(() => {
  app.unmount();
  sys.stop();
  document.body.replaceChildren();
  document.title = '';
});

it('has what needs the person in the toolbar with the keys for the next one, and goes to what is chosen there', () => {
  open();
  [...document.querySelectorAll('button')].find((button) => button.textContent === 'Which branch? cmd+j')!.click();
  expect(sent.splice(0)).toEqual([{ type: 'OPEN_ATTENTION', key: 'fixture/chat/1' }]);
});

it.each([true, false])('leads to the settings of the surface that is open when it has some: %s', (areThere) => {
  settings.areThere = areThere;
  open();
  const rows = [...document.querySelectorAll('li')].map((row) => row.textContent);
  expect(rows).toEqual(['Open in new window', ...(areThere ? ['Settings'] : []), 'Main area']);
});

it('has somebody new read the letter of a pack in place of the chat, which sets up the app once that is closed', async () => {
  open(WebApp, {}, true);
  const chat = () => document.querySelector('[aria-label="Chat"]')!.textContent;
  // The window is there before any pack's frontend, and the letter comes with one
  expect(chat()).toBe('');
  try {
    fePacks.registerPackFE({ id: 'fixture', appExtensions: { welcome: { render: () => 'Hello' } } });
    await expect.poll(chat).toBe('Hello');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    sys.send({ ref: HOST.application }, { type: 'CLOSE' });
    await expect.poll(chat).toBe('chat');
  } finally {
    fePacks.unregisterPackFE('fixture');
  }
});

it.each([
  ['the main window', WebApp],
  ['a popped-out window', SurfacePopoutApp],
])('draws nothing of the surface that stands in for one a pack still has to bring, in %s', async (_which, window) => {
  open(window, { pendingSurfaceId: 'fixture/board' });
  const areas = () => [...document.querySelectorAll('output')].map((area) => area.textContent);
  expect(areas()).not.toContain('canvas');
  // Nor anything to do with it
  expect(document.querySelectorAll('li')).toHaveLength(0);

  sys.send({ ref: HOST.application }, { type: 'BROUGHT' });
  await expect.poll(areas).toContain('canvas');
});

it('names a popped-out window after the surface in it, once that is there', async () => {
  open(SurfacePopoutApp, { pendingSurfaceId: 'fixture/board' });
  expect(document.title).toBe('');
  sys.send({ ref: HOST.application }, { type: 'BROUGHT' });
  await expect.poll(() => document.title).toBe('Chat — apack');
});
