// A surface that is one component, as the shell knows surfaces: its machine is where the page is, and nothing else.
import { state } from '@apackdev/state';
import { defineComponent, h, provide, type Component } from 'vue';
import type { OpenEntity } from '../events/index.ts';
import type { FeatureRef } from '../ids/refs.ts';
import { isEqual } from '../utils/shared.ts';
import type { SurfaceChrome } from './chrome.ts';
import { createNavHistory, goBack, goForward, pushNavHistory, type NavHistory } from './nav-history.ts';
import { entityTypeOf } from './navigation.ts';
import { currentPlace, PAGE, type PageData, type PageEvent, type PlaceData, type VisitedPlace } from './place.ts';
import type { TrailClickEvent } from './route-trailer.ts';
import { surfaceStorage } from './surface-storage.ts';
import type { SurfaceDefinition, SurfaceLifecycleEvent } from './surface.ts';
import { windowMemory } from './window-memory.ts';

const HOME: VisitedPlace = { params: {}, breadcrumbs: [] };

/** The page at the last place of this history */
function pageAt(history: NavHistory<VisitedPlace>): Pick<PageData, 'history' | 'at'> {
  const { name, params } = currentPlace(history);
  return { history, at: name === undefined ? {} : { [name]: params } };
}

/** Every crumb's target. The shell mounts a surface again when its last one changes, and a page is one component throughout */
const TARGET = 'page';

export interface PageSurfaceOptions {
  /** The surface's ref, which its places are kept under */
  ref: FeatureRef;
  /** What its first crumb says, which leads home */
  label: string;
  page: Component;
  /** The entity types it opens, each at the place named after it */
  opens?: readonly string[];
}

/** What the shell runs and draws for a surface that is only a page */
export function pageSurface({
  ref,
  label,
  page,
  opens = [],
}: PageSurfaceOptions): Pick<SurfaceDefinition, 'state' | 'chrome'> & { canvas: Component } {
  const name = `page:${ref}`;
  const isPlaceOf = (one: PlaceData, other: PlaceData) => one.name === other.name && isEqual(one.params, other.params);

  /** Where the page was when this window last drew it, or when the app was last closed */
  const kept = (): NavHistory<VisitedPlace> => {
    const inWindow = windowMemory().get(name) as NavHistory<VisitedPlace> | undefined;
    const stored = surfaceStorage(ref).get('place');
    return inWindow ?? createNavHistory(stored ? (JSON.parse(stored) as VisitedPlace) : HOME);
  };
  const moved = (history: NavHistory<VisitedPlace>, { isStored }: PageData): { data: Partial<PageData> } => {
    windowMemory().set(name, history);
    if (isStored) surfaceStorage(ref).set('place', JSON.stringify(currentPlace(history)));
    return { data: pageAt(history) };
  };
  /** What the page was asked to do where it was isn't meant for where it is now */
  const elsewhere = (history: NavHistory<VisitedPlace>, data: PageData) => ({ data: { ...moved(history, data).data, command: undefined } });
  const go = (to: PlaceData, data: PageData, replace = false) => {
    if (isPlaceOf(currentPlace(data.history), to)) return undefined;
    const place = { ...(to.name !== undefined && { name: to.name }), params: to.params, breadcrumbs: [] };
    return elsewhere(replace ? replaced(data.history, place) : pushNavHistory(data.history, place), data);
  };

  return {
    state: state<
      { data: PageData },
      PageEvent | OpenEntity | TrailClickEvent<PlaceData> | SurfaceLifecycleEvent | { type: 'NAVIGATE_BACK' } | { type: 'NAVIGATE_FORWARD' }
    >()({
      data: { ...pageAt(createNavHistory(HOME)), isStored: false, command: undefined },
      on: {
        SURFACE_STARTED: ({ ownsAppLayout }) => ({ data: { ...pageAt(kept()), isStored: ownsAppLayout } }),
        'PAGE.GO': ({ name, params, replace }, { data }) => go({ name, params }, data, replace),
        TRAIL_CLICK: ({ info }, { data }) => (info ? go(info, data) : undefined),
        OPEN_ENTITY: ({ id }, { data }) => {
          const type = entityTypeOf(id);
          return opens.includes(type) ? go({ name: type, params: { id } }, data) : undefined;
        },
        NAVIGATE_BACK: (_event, { data }) => {
          const back = goBack(data.history);
          return back ? elsewhere(back.history, data) : undefined;
        },
        NAVIGATE_FORWARD: (_event, { data }) => {
          const forward = goForward(data.history);
          return forward ? elsewhere(forward.history, data) : undefined;
        },
        'PAGE.BREADCRUMBS': ({ at, breadcrumbs }, { data }) => {
          const here = currentPlace(data.history);
          // Said of the place it read them at, which the page may have left since
          if (!isPlaceOf(here, at) || isEqual(here.breadcrumbs, breadcrumbs)) return undefined;
          return moved(replaced(data.history, { ...here, breadcrumbs }), data);
        },
        'PAGE.RUN': ({ name }) => ({ data: { command: { name } } }),
        'PAGE.TAKEN': () => ({ data: { command: undefined } }),
      },
    }),
    chrome: {
      breadcrumb: ({ data }) => {
        const here = currentPlace(data.history);
        const crumbs = here.name === undefined ? [] : here.breadcrumbs;
        return [{ label, target: TARGET, info: HOME }, ...crumbs.map(({ label, to }) => ({ label, target: TARGET, info: to }))];
      },
    } satisfies SurfaceChrome<{ readonly data: PageData }>,
    canvas: defineComponent({
      name: 'PageSurface',
      setup() {
        provide(PAGE, ref);
        return () => h(page);
      },
    }),
  };
}

/** The same history with `place` where the page is now */
function replaced(history: NavHistory<VisitedPlace>, place: VisitedPlace): NavHistory<VisitedPlace> {
  return { ...history, stack: history.stack.with(history.index, place) };
}
