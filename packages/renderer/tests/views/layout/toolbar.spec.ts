import { afterEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, type App } from 'vue';
import type { SurfaceNavigationItem } from '@apackdev/host/fe';
import { resolveName } from '@apackdev/sdk/ids';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';
import Toolbar from '@/views/layout/Toolbar.vue';

vi.mock('@/main', () => ({ applicationState: { send: vi.fn() } }));
vi.mock('@/views/layout/WindowControls.vue', () => ({ default: defineComponent({ render: () => null }) }));
const { openMenu } = vi.hoisted(() => ({ openMenu: vi.fn() }));
vi.mock('@/views/layout/ToolbarSurfaceContextMenu.vue', () => ({
  default: defineComponent({ expose: ['open'], methods: { open: openMenu }, render: () => null }),
}));
let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
});

it('selects a loaded tab and opens an unloaded one through the shell, dimmed and labelled as not loaded', async () => {
  const surfaces: SurfaceNavigationItem[] = [
    { id: resolveName('view', 'alpha'), label: 'Alpha', visible: true, loaded: true },
    { id: resolveName('view', 'beta'), label: 'Beta', visible: true, loaded: false },
  ];
  const selected = vi.fn();
  const opened = vi.fn();
  const el = document.createElement('div');
  app = createApp(
    defineComponent({
      setup: () => () =>
        h(Toolbar, {
          surfaces,
          activeSurface: { id: 'alpha/view' } as never,
          onSelectSurface: selected,
          onOpenSurface: opened,
        }),
    }),
  );
  app.mount(el);
  await nextTick();
  const button = (id: string) => el.querySelector<HTMLButtonElement>(`[data-onboarding-id="surface-${id}"]`)!;
  expect(button('beta/view').title).toBe('Beta (not loaded yet)');
  expect(button('beta/view').className).toContain('opacity-50');
  expect(button('alpha/view').className).not.toContain('opacity-50');
  button('alpha/view').click();
  button('beta/view').click();
  expect(selected.mock.calls).toEqual([['alpha/view']]);
  expect(opened.mock.calls).toEqual([['beta/view']]);
});

it("opens a surface's menu and pops it out from the keyboard", async () => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  const popout = vi.fn();
  vi.stubGlobal('electronAPI', { surfaces: { popout } });
  const surface: SurfaceNavigationItem = { id: resolveName('view', 'alpha'), label: 'Alpha', visible: true, loaded: true };
  const el = document.body.appendChild(document.createElement('div'));
  try {
    app = createApp(
      defineComponent({
        setup() {
          useGestureKeys();
          return () => h(Toolbar, { surfaces: [surface], activeSurface: { id: 'other/view' } as never });
        },
      }),
    );
    app.mount(el);
    await nextTick();
    const button = el.querySelector<HTMLButtonElement>('[title="Alpha"]')!;
    button.focus();
    const press = (key: string, modifiers: KeyboardEventInit) =>
      button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));

    press('F10', { shiftKey: true });
    expect(openMenu).toHaveBeenCalledExactlyOnceWith(expect.anything(), surface);
    press('Enter', { metaKey: true });
    expect(popout).toHaveBeenCalledExactlyOnceWith('alpha/view', 'Alpha');
  } finally {
    el.remove();
    vi.unstubAllGlobals();
  }
});
