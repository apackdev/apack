// @vitest-environment jsdom
// A surface that is only a page: where it is, how it gets elsewhere, and that a link, back and forward, a reconnect and
// the next start of the app all lead to a place. The shell's part is played here by a state system and the events the
// shell sends a surface.
import { system, type AnyEvent, type Asks, type Shape, type State, type System } from '@apackdev/state';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue';
import type { FeatureRef } from '../../src/ids/index.ts';
import type { BreadcrumbItem } from '../../src/fe/chrome.ts';
import { pageSurface } from '../../src/fe/page-surface.ts';
import { usePlace, type Place } from '../../src/fe/place.ts';
import { startFeTestRuntime } from '../../src/testing/fe-runtime.ts';

type Places = { Note: { id: string }; archive: { year?: number } };
const REF = 'pack/notes' as FeatureRef;

let sys: System;
let stop: () => void;
let app: App | undefined;
let place: Place<Places>;
let title: ReturnType<typeof ref<string | undefined>>;

const Page = defineComponent({
  setup() {
    place = usePlace<Places>();
    place.breadcrumbs(() => {
      const year = place.at('archive')?.year;
      return year === undefined
        ? [{ label: title.value }]
        : [{ label: 'Archive', to: { name: 'archive', params: {} } }, { label: String(year) }];
    });
    return () => h('p', place.at('Note')?.id ?? 'home');
  },
});
const surface = pageSurface({ ref: REF, label: 'Notes', page: Page, opens: ['Note'] });

/** Starts the surface and draws it, as the shell does on opening a window and after every reconnect */
function open(ownsAppLayout = true): HTMLElement {
  sys.start(REF, surface.state as State<Shape, AnyEvent, Asks>);
  sys.send({ ref: REF }, { type: 'SURFACE_STARTED', ownsAppLayout } as never);
  const element = document.createElement('div');
  app = createApp(surface.canvas as never);
  app.mount(element);
  return element;
}
function close(): void {
  app?.unmount();
  app = undefined;
  sys.stop({ ref: REF } as never);
}
const shell = (event: object) => sys.send({ ref: REF }, event as never);
const trail = (): BreadcrumbItem[] =>
  (surface.chrome as { breadcrumb: (of: unknown) => BreadcrumbItem[] }).breadcrumb(sys.read({ ref: REF }));

beforeEach(() => {
  localStorage.clear();
  title = ref<string>();
  sys = system({ side: 'window' });
  stop = startFeTestRuntime({ stateSystem: sys });
});
afterEach(() => {
  close();
  sys.stop();
  stop();
});

describe('usePlace', () => {
  it('starts at home and goes to a place with what it is open with', async () => {
    const page = open();
    expect([page.textContent, place.at('Note')]).toEqual(['home', undefined]);
    place.go('Note', { id: 'Note-1' });
    await nextTick();
    expect([page.textContent, place.at('Note'), place.at('archive')]).toEqual(['Note-1', { id: 'Note-1' }, undefined]);
    place.home();
    await nextTick();
    expect(page.textContent).toBe('home');
  });

  it('goes back and forward through where the page was, and past what replaced it', () => {
    open();
    place.go('Note', { id: 'Note-1' });
    place.go('Note', { id: 'Note-1' });
    place.go('Note', { id: 'Note-2' });
    place.go('Note', { id: 'Note-3' }, { replace: true });
    shell({ type: 'NAVIGATE_BACK' });
    expect(place.at('Note'), 'going where the page is already was no move').toEqual({ id: 'Note-1' });
    shell({ type: 'NAVIGATE_FORWARD' });
    expect(place.at('Note')).toEqual({ id: 'Note-3' });
    place.back();
    place.back();
    place.back();
    expect(place.at('Note')).toBeUndefined();
  });

  it('is for a page: anywhere else it says so', () => {
    expect(() => createApp(Page).mount(document.createElement('div'))).toThrow('in no surface with a `page`');
  });
});

describe('a page in the shell', () => {
  it('opens the entities it says it opens, each at the place named after it', () => {
    open();
    shell({ type: 'OPEN_ENTITY', id: 'Note-7' });
    expect(place.at('Note')).toEqual({ id: 'Note-7' });
    shell({ type: 'OPEN_ENTITY', id: 'Thread-1' });
    expect(place.at('Note')).toEqual({ id: 'Note-7' });
  });

  it('shows its own name, then what the page says of the place it is at', async () => {
    open();
    expect(trail()).toEqual([{ label: 'Notes', target: 'page', info: { params: {}, breadcrumbs: [] } }]);

    place.go('Note', { id: 'Note-1' });
    await nextTick();
    expect(
      trail().map(({ label }) => label),
      'a crumb with no label yet is left out',
    ).toEqual(['Notes']);
    title.value = 'First';
    await nextTick();
    expect(trail().map(({ label }) => label)).toEqual(['Notes', 'First']);

    place.go('archive', { year: 2024 });
    await nextTick();
    expect(trail().map(({ label }) => label)).toEqual(['Notes', 'Archive', '2024']);
    const archive = trail()[1]!;
    shell({ type: 'TRAIL_CLICK', target: archive.target, info: archive.info });
    expect(place.at('archive')).toEqual({});
    shell({ type: 'TRAIL_CLICK', target: trail()[0]!.target, info: trail()[0]!.info });
    expect([place.at('archive'), place.at('Note')]).toEqual([undefined, undefined]);
  });

  it('is where it was after a reconnect, with its whole history, and after the app was closed', async () => {
    open();
    place.go('Note', { id: 'Note-1' });
    place.go('Note', { id: 'Note-2' });
    title.value = 'Second';
    await nextTick();
    close();
    title.value = undefined;
    open();
    expect(place.at('Note')).toEqual({ id: 'Note-2' });
    place.back();
    expect(place.at('Note')).toEqual({ id: 'Note-1' });
    place.forward();
    close();

    // Another window, as the next start of the app is: it has what was stored and no memory
    stop();
    stop = startFeTestRuntime({ stateSystem: sys });
    open();
    expect(place.at('Note')).toEqual({ id: 'Note-2' });
    place.back();
    expect(place.at('Note'), 'the place is kept, and not how the page got there').toEqual({ id: 'Note-2' });
  });

  it("is kept for the next start only by the window that holds the app's layout", () => {
    open(false);
    place.go('Note', { id: 'Note-1' });
    expect(localStorage).toHaveLength(0);
  });
});
