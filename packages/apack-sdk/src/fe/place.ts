// Where a page is: which of its places is open, and what it is open with. The shell keeps it rather than the component,
// so the app's back and forward, a link from elsewhere and a restart all lead to a place.
import { inject, watch, type InjectionKey } from 'vue';
import type { FeatureRef } from '../ids/refs.ts';
import { boundFeHost } from '../runtime/fe-host.ts';
import type { NavHistory } from './nav-history.ts';
import { plainData } from './plain-data.ts';
import { _useSurfaceData } from './surface-data.ts';

/** The page a component is in, by its surface's ref */
export const PAGE: InjectionKey<FeatureRef> = Symbol('page');

/** One place of a page as data. The one without a name is home */
export interface PlaceData {
  readonly name?: string;
  readonly params: object;
}
/** A crumb as the shell draws it, and the place it leads to */
export interface BreadcrumbData {
  readonly label: string;
  readonly to?: PlaceData;
}
/** A place in a page's history, with what the header said there, so it says it at once when the page is back */
export interface VisitedPlace extends PlaceData {
  readonly breadcrumbs: readonly BreadcrumbData[];
}
/** What a page's surface holds */
export interface PageData {
  readonly history: NavHistory<VisitedPlace>;
  /** Whether this window is the one that stores where the page is, for the next start */
  readonly isStored: boolean;
}
export type PageEvent =
  | ({ readonly type: 'PAGE.GO'; readonly replace?: boolean } & PlaceData)
  | { readonly type: 'PAGE.BREADCRUMBS'; readonly at: PlaceData; readonly breadcrumbs: readonly BreadcrumbData[] };

/** A page's places by name, each with what it is open with */
type PlacesOf<P> = { [Name in keyof P]: object };
/** One of them: `{ name: 'Prompt', params: { id } }` */
type PlaceOf<P> = { [Name in keyof P & string]: { readonly name: Name; readonly params: P[Name] } }[keyof P & string];

/** Where a page is, and how it gets elsewhere */
export interface Place<P> {
  /** What the place `name` is open with, when that is where the page is: `place.at('Prompt')?.id` */
  at<Name extends keyof P & string>(name: Name): Readonly<P[Name]> | undefined;
  /** Opens a place. `replace` puts it where the page is now in its history, so going back skips this one */
  go<Name extends keyof P & string>(
    name: Name,
    ...given: {} extends P[Name] ? [params?: P[Name], options?: { replace?: boolean }] : [params: P[Name], options?: { replace?: boolean }]
  ): void;
  /** Goes where no place is open */
  home(): void;
  back(): void;
  forward(): void;
  /**
   * What the header shows after the surface's own name while a place is open, each leading `to` a place or nowhere:
   *
   * ```ts
   * place.breadcrumbs(() => [{ label: open.data?.label }]);
   * ```
   *
   * It follows what it reads. One without a label yet is left out.
   */
  breadcrumbs(read: () => readonly { readonly label: string | undefined; readonly to?: PlaceOf<P> }[]): void;
}

/**
 * Where this page is, and what goes elsewhere in it. Name its places, each with what it needs:
 *
 * ```ts
 * const place = usePlace<{ Prompt: { id: IdOf<'Prompt'> }; archive: {} }>();
 * const open = view.byId(() => place.at('Prompt'));
 * ```
 *
 * A page starts at home, or where it was when the app was last closed. A place holds what says which thing is open, never
 * the thing: that is a view's to show, and it may be gone when the page comes back. For a feature's `page` and the
 * components in it; a surface with a machine keeps its own place.
 */
export function usePlace<P extends PlacesOf<P>>(): Place<P> {
  const page = inject(PAGE, undefined);
  if (!page) throw new Error('usePlace() is for a page and the components in it: this component is in no surface with a `page`');
  const { stateSystem } = boundFeHost();
  const history = _useSurfaceData(page, (data: PageData) => data.history, { retainOnStop: true });
  const here = (): VisitedPlace | undefined => history.value && currentPlace(history.value);
  const send = (event: PageEvent | { type: 'NAVIGATE_BACK' | 'NAVIGATE_FORWARD' }) => stateSystem.send({ ref: page }, event);
  return {
    at: (name) => (here()?.name === name ? (here()!.params as P[typeof name]) : undefined),
    go: (name, ...[params, options]) => send({ type: 'PAGE.GO', name, params: plainData(params ?? {}), ...options }),
    home: () => send({ type: 'PAGE.GO', params: {} }),
    back: () => send({ type: 'NAVIGATE_BACK' }),
    forward: () => send({ type: 'NAVIGATE_FORWARD' }),
    breadcrumbs: (read) => {
      watch(
        () => {
          const { name, params } = here() ?? { params: {} };
          const breadcrumbs = plainData(read()).flatMap(({ label, to }) => (label ? [{ label, ...(to && { to }) }] : []));
          return { type: 'PAGE.BREADCRUMBS', at: { ...(name !== undefined && { name }), params }, breadcrumbs } as const;
        },
        send,
        { immediate: true },
      );
    },
  };
}

export const currentPlace = ({ stack, index }: NavHistory<VisitedPlace>): VisitedPlace => stack[index]!;
