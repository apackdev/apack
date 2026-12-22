// The rail beside a pack whose frontend arrives after its declaration, as every pack's does: what the rail knows of the
// surface moves with the shell accepting that frontend, and with nothing else.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, type App, type ComputedRef } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, provideHostState, type SurfaceNavigationItem } from '@apackdev/host/fe';
import { useSurfaceNavigation } from '@/views/layout/surface-navigation';

const bindings = vi.hoisted(() => new Map<string, unknown>());
const declaration = { label: 'Notes' };
const revisions = { declarationRevision: 'd1', buildRevision: 'b1' };
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: {
    status: () => 'ready',
    subscribe: () => () => {},
    surfaces: () => [{ featureRef: 'memos/notes', packId: 'memos', origin: 'installed', enabled: true, declaration, ...revisions }],
  },
}));
vi.mock('@/runtime/packs', () => ({ fePacks: { surfaceBindings: () => bindings } }));

/** What the rail reads of the shell */
const shell = state<
  { data: { surfaceVisibility: Record<string, boolean>; acceptedPackRuntimes: Record<string, string> } },
  { type: 'ACCEPTED'; packId: string }
>()({
  data: { surfaceVisibility: {}, acceptedPackRuntimes: {} },
  on: { ACCEPTED: ({ packId }) => ({ data: { acceptedPackRuntimes: { [packId]: 'r1' } } }) },
});

let app: App;
let sys: ReturnType<typeof system>;
let accept: () => void;
let items: ComputedRef<SurfaceNavigationItem[]>;

beforeEach(() => {
  bindings.clear();
  sys = system({ side: 'window' });
  const started = sys.start(HOST.application, shell);
  accept = () => {
    bindings.set('memos/notes', {
      packId: 'memos',
      registrationId: 'r1',
      declaration,
      binding: { id: 'memos/notes', icon: 'its icon' },
      ...revisions,
    });
    sys.send(started, { type: 'ACCEPTED', packId: 'memos' });
  };
  app = createApp(
    defineComponent({
      setup: () => {
        items = useSurfaceNavigation();
        return () =>
          h(
            'p',
            items.value.map(({ label }) => label),
          );
      },
    }),
  );
  provideHostState(app, sys);
  app.mount(document.createElement('div'));
});
afterEach(() => {
  app.unmount();
  sys.stop();
});

it('shows a tab as loaded, with its icon, once the shell accepts its frontend', async () => {
  expect(items.value).toMatchObject([{ id: 'memos/notes', loaded: false, icon: undefined }]);
  accept();
  await nextTick();
  expect(items.value).toMatchObject([{ id: 'memos/notes', loaded: true, icon: 'its icon' }]);
});
