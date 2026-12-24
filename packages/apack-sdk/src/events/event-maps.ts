// Which events each feature takes, in types: what a contract says of one, the maps a pack's `#generated/events` is written
// in, and the sends checked against them.
import type { FeatureRef } from '../ids/refs.ts';
import type { HostLifecycleEvents } from '../framework/define-system.ts';
import type { AskArgs, AskOptions, AskOutcome, AskProgress, SystemAskMap, UntypedAskOutcome } from './ask.ts';
import type { FeatureSettingsUpdated } from './host-events.ts';

type UntypedEvent = { type: string; [key: string]: unknown };

/** A surface's name → the events that surface receives */
export type SurfaceEvents = { [surface: string]: { type: string } };

/** A system's name → the events that system receives. What it is asked is apart (`SystemAskMap`) */
export type SystemEventMap = { [system: string]: { type: string } };

/** `M` keyed `<PackId>/<key>`: a pack's features by their refs */
export type Qualified<PackId extends string, M> = { [K in keyof M & string as `${PackId}/${K}`]: M[K] };

/**
 * `M`, keyed by refs, as pack `PackId`'s code names its keys: its own features by feature id (their refs are for
 * other packs), every other feature by ref
 */
export type WithOwnNames<PackId extends string, M> = {
  [K in keyof M & string as K extends `${PackId}/${infer FeatureId}` ? FeatureId : K]: M[K];
};

/** The events a system receives from outside itself, from its feature's `Contract`: what others may tell it */
export type IncomingOnlyEventsOf<C> = [C] extends [never]
  ? never
  : C extends { incoming: infer Events }
    ? Extract<Events, { type: string }>
    : never;

/** The events a system sends to surfaces, from its feature's `Contract` */
export type OutgoingEventsOf<C> = C extends { outgoing: infer Events } ? Events : never;

/**
 * Every event a surface's `Contract` says another surface may send it, across audiences. A contract with no `inbox`
 * publishes state only and receives nothing but its own system's events.
 */
export type SurfaceInboxOf<C> = C extends { inbox: infer Audiences } ? Extract<Audiences[keyof Audiences], { type: string }> : never;

/** The part of a surface's inbox that another pack may send: its `public` audience alone */
export type PublicSurfaceInboxOf<C> = C extends { inbox: { public: infer Events } } ? Extract<Events, { type: string }> : never;

/** Whether `T` is a union of several types */
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : false;

/** `Event` for one target and one event type; otherwise nothing is sendable, but `type` stays for completions */
type OneSend<Unions extends boolean, Type, Event> = true extends Unions
  ? { type: Type; 'send one event type to one target': never }
  : Event;

/** The members of `E` whose `type` (a literal, a union or a template literal) accepts `Type` */
type EventsOfType<E, Type> = E extends { type: infer T } ? (Type extends T ? E : never) : never;

/** Each member of `E` without `type`, keeping named fields beside an index signature (which `Omit` drops) */
type WithoutType<E> = E extends unknown ? { [K in keyof E as K extends 'type' ? never : K]: E[K] } : never;

/** `sendToSurface` and `broadcast`; any feature's surface, by its ref, takes what every surface does */
export type TypedSendToSurface<M extends SurfaceEvents> = (<P extends keyof M & string>(
  surface: P,
  event: OneSend<IsUnion<P>, M[P]['type'], M[P]>,
) => void)
  & ((surface: FeatureRef, event: FeatureSettingsUpdated) => void);

/**
 * `sendToWindow`, with the connection it goes to in front: never `undefined`, so whoever has none says what happens then
 */
export type TypedSendToWindow<M extends SurfaceEvents> = (<P extends keyof M & string>(
  client: string,
  surface: P,
  event: OneSend<IsUnion<P>, M[P]['type'], M[P]>,
) => void)
  & ((client: string, surface: FeatureRef, event: FeatureSettingsUpdated) => void);

/**
 * `tell`; `type` picks the event, so a missing field names it. A role (`{ role: 'agents' }`) names whichever system plays
 * it, which the build can't know, so its event is unchecked. Any feature's system, by its ref, takes what every one does
 */
export type TypedTell<S extends SystemEventMap> = (<Id extends keyof S & string, Type extends S[Id]['type']>(
  system: Id,
  event: OneSend<IsUnion<Id> | IsUnion<Type>, Type, { type: Type } & WithoutType<EventsOfType<S[Id], Type>>>,
) => void)
  & ((target: { role: string }, event: UntypedEvent) => void)
  & ((system: FeatureRef, event: HostLifecycleEvents) => void);

/** `ask`: its arguments, its answer and its refusals are those the ask declares. A role's are unchecked */
export type TypedAsk<A extends SystemAskMap> = (<Id extends keyof A & string, K extends keyof A[Id] & string>(
  system: Id,
  name: K,
  ...given: {} extends AskArgs<A[Id][K]>
    ? [args?: AskArgs<A[Id][K]>, options?: AskOptions<AskProgress<A[Id][K]>>]
    : [args: AskArgs<A[Id][K]>, options?: AskOptions<AskProgress<A[Id][K]>>]
) => Promise<AskOutcome<A[Id][K]>>)
  & ((target: { role: string }, name: string, args?: object, options?: AskOptions) => Promise<UntypedAskOutcome>);

/** A pack's sends, each as `createSends` describes it */
export interface TypedEvents<P extends SurfaceEvents, S extends SystemEventMap, A extends SystemAskMap = {}> {
  broadcast: TypedSendToSurface<P>;
  sendToWindow: TypedSendToWindow<P>;
  sendToSurface: TypedSendToSurface<P>;
  tell: TypedTell<S>;
  ask: TypedAsk<A>;
}
