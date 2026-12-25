// Which events each feature takes, in types: what a contract says of one, and the sends checked against maps of them, which a
// pack's `#generated/events` hands out.
import type { FeatureRef } from '../ids/refs.ts';
import type { HostLifecycleEvents } from '../framework/define-system.ts';
import type { FeatureSettingsUpdated } from './host-events.ts';

type UntypedEvent = { type: string; [key: string]: unknown };

/** A surface's name → the events that surface receives */
type SurfaceEvents = { [surface: string]: { type: string } };

/** A system's name → the events that system receives. What it is asked is apart */
type SystemEventMap = { [system: string]: { type: string } };

/** The events a system receives from outside itself, from its feature's `Contract`: what others may tell it */
export type IncomingOnlyEventsOf<C> = [C] extends [never]
  ? never
  : C extends { incoming: infer Events }
    ? Extract<Events, { type: string }>
    : never;

/** The events a system sends to surfaces, from its feature's `Contract` */
export type OutgoingEventsOf<C> = C extends { outgoing: infer Events } ? Events : never;

/**
 * What a surface's `Contract` says the other features may send it (`inbox: { type: 'MEMO.OPEN'; id: string }`), beside what
 * its own feature's system does
 */
export type SurfaceInboxOf<C> = C extends { inbox: infer Events } ? Extract<Events, { type: string }> : never;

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
