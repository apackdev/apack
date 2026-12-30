// What the window draws around and over its surfaces: the tour a pack brings, what it asks and says, the recovery of the
// settings, and the newer version of the app.
//
// Mocked here: `@/main`, which is the window's boot, and the four sibling views, none of which this case is
// about. The registry is the real one (`@/runtime/packs`), and the pack registers through it as the loader does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, type App as VueApp } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, provideHostState } from '@apackdev/host/fe';
import { fePacks } from '@/runtime/packs';
import { windowPrompts } from '@/runtime/prompts';
import App from '@/views/App.vue';

vi.mock('@/views/WebApp.vue', () => ({
  default: defineComponent({ render: () => h('div', { class: 'web-app' }, h('button', 'A surface')) }),
}));
vi.mock('@/views/palette/WindowPalette.vue', () => ({ default: defineComponent({ render: () => null }) }));
vi.mock('@/views/updates/UpdateButton.vue', () => ({ default: defineComponent({ render: () => h('div', { class: 'update' }) }) }));
vi.mock('@/views/SurfacePopoutApp.vue', () => ({ default: defineComponent({ render: () => h('div', { class: 'popout' }) }) }));
vi.mock('@/views/settings/SettingsRecovery.vue', () => ({ default: defineComponent({ render: () => h('div', { class: 'recovery' }) }) }));
// A real ref, not a plain object: `App.vue` branches on `v-if="recovery"`, and a plain `{ value: undefined }`
// is truthy there, so the window would render the recovery view and none of what most cases are about
const recovery = vi.hoisted(() => ({ current: undefined as object | undefined }));
vi.mock('@/runtime/settings', async () => {
  const { shallowRef } = await import('vue');
  return { useSettingsRecovery: () => shallowRef(recovery.current) };
});

// jsdom has none, and the notices are measured by one
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const stubShellState = state<
  {
    states: {
      onboarding: { states: { letter: Record<string, never> } };
      running: { states: { connecting: Record<string, never>; connected: Record<string, never> } };
    };
  },
  { type: 'LOSE' } | { type: 'CONNECT' }
>()({
  initial: 'onboarding',
  states: {
    onboarding: {
      initial: 'letter',
      states: { letter: {} },
      on: { LOSE: () => ({ at: 'running.connecting' }) },
    },
    running: { initial: 'connecting', states: { connecting: {}, connected: {} }, on: { CONNECT: () => ({ at: 'running.connected' }) } },
  },
});

const Tour = defineComponent({ render: () => h('div', { class: 'pack-tour' }, 'Shall I?') });

/** A pack's frontend loading, as the loader does it */
function registerTourPack(): void {
  fePacks.registerPackFE({ id: 'tour-pack', appExtensions: { tour: Tour } });
}

let app: VueApp | undefined;
let stateSys: ReturnType<typeof system> | undefined;

function render(): HTMLElement {
  const el = document.createElement('div');
  stateSys = system({ side: 'window' });
  stateSys.start(HOST.application, stubShellState);
  app = createApp(App);
  provideHostState(app, stateSys);
  app.mount(el);
  return el;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  app?.unmount();
  app = undefined;
  stateSys?.stop();
  stateSys = undefined;
  fePacks.unregisterPackFE('tour-pack');
  recovery.current = undefined;
});

describe('the tour a pack contributes', () => {
  afterEach(() => history.replaceState(null, '', '/'));

  it('is drawn over all of the app in the copy that shows a person around', async () => {
    history.replaceState(null, '', '/?tour=1');
    const mounted = render();
    registerTourPack();
    await settle();
    expect(mounted.querySelector('.web-app')).not.toBeNull();
    expect(mounted.lastElementChild?.className).toBe('pack-tour');
  });

  it('is not drawn in the app itself', async () => {
    registerTourPack();
    const mounted = render();
    await settle();
    expect(mounted.querySelector('.pack-tour')).toBeNull();
  });
});

describe('the keys every surface of the window has', () => {
  it('ask for the menu of what has the focus on Shift+F10, which macOS sends no event for', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    const mounted = document.body.appendChild(render());
    try {
      const control = mounted.querySelector('button')!;
      const asked = vi.fn((event: Event) => event.target === control);
      mounted.addEventListener('contextmenu', asked);
      control.focus();
      control.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
      expect(asked).toHaveReturnedWith(true);
    } finally {
      mounted.remove();
      vi.unstubAllGlobals();
    }
  });
});

// The wait for the backend lies over every dialog: a question that came with it, a link's say, would be answered unseen
it('asks what comes while the backend is awaited once that is there', async () => {
  const mounted = document.body.appendChild(render());
  const question = () => document.querySelector('[role="alertdialog"]')?.textContent;
  try {
    stateSys!.send({ ref: HOST.application } as never, { type: 'LOSE' } as never);
    await settle();
    const answer = windowPrompts.confirm({ title: 'Install memos?', action: 'Install' });
    await settle();
    expect(question()).toBeUndefined();
    stateSys!.send({ ref: HOST.application } as never, { type: 'CONNECT' } as never);
    await settle();
    expect(question()).toContain('Install memos?');
    windowPrompts.asked[0].settle(false as never);
    await expect(answer).resolves.toBe(false);
  } finally {
    mounted.remove();
  }
});

it('has the newer version of the app itself for as long as the main window has no toolbar', async () => {
  const mounted = render();
  const hasIt = () => mounted.querySelector('.update') !== null;
  expect(hasIt(), 'somebody new is set up').toBe(true);
  stateSys!.send({ ref: HOST.application } as never, { type: 'LOSE' } as never);
  await settle();
  expect(hasIt(), 'the toolbar is there').toBe(false);
});

it('has the newer version of the app beside settings that keep it from starting, and none in a popout', () => {
  recovery.current = {};
  expect(render().querySelector('.update')).not.toBeNull();
  app!.unmount();
  stateSys!.stop();
  history.replaceState(null, '', '/?popout=surface&surfaceId=mine/notes');
  try {
    expect(render().querySelector('.update')).toBeNull();
  } finally {
    history.replaceState(null, '', '/');
  }
});

it.each([
  ['the app', undefined, '.web-app'],
  ['the page that recovers the settings', {}, '.recovery'],
])('says what the window is told over %s', async (_what, recovering, drawn) => {
  recovery.current = recovering;
  const mounted = render();
  expect(mounted.querySelector(drawn)).not.toBeNull();
  windowPrompts.notify({ kind: 'error', title: 'Couldn’t save the note' });
  await settle();
  expect(mounted.textContent).toContain('Couldn’t save the note');
  windowPrompts.dismiss(windowPrompts.notices[0]);
});
