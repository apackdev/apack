// What a pack's `#generated` modules are written with. Each of those is a door that the pack's own code goes through by
// name: to its data, its settings, its features. What the names are is worked out here, from what the pack's modules
// export, so a new field or command is there in the editor as it is written, before anything is generated again.
//
// The modules a door reads the types of use that door themselves. That is no circle while nothing is worked out before
// it is asked for by name, which decides the form of everything here: a door is an interface over mapped types, and no
// parameter is constrained by what checking it would have to read a feature for.
import type { AnyState, AskFailure, AskShape, EventsOf, Outcome, ShapeOf as StateShapeOf, Value } from '@apackdev/state';
import type { vueBinding } from '@apackdev/state/vue';
import type {
  BaseEntity,
  CreateFields,
  EARS,
  EarsSchema,
  EntityNameArg,
  EntityShapes,
  OptionalField,
  RowArg,
  RowIdentity,
  ShapeOf,
  ShortCodeIdentity,
  TypedEars,
  WritableField,
  WriteBuilder,
} from '@elmdb/ears';
import type { Entity, NewOf, Relation, RowOf } from '../define/entity.ts';
import type { FeatureAsks, FeatureEvents, SettingFieldsOf, SystemAsks, ViewsOf } from '../define/feature.ts';
import type { Held } from '../define/fields.ts';
import type { afterCommit, savepoint } from '../ears/index.ts';
import type {
  AskOptions,
  HostSurfaceEvents,
  HostSystemAsks,
  HostSystemEvents,
  NormalizeAsks,
  OutgoingEventsOf,
  SurfaceInboxOf,
  TypedSendToSurface,
  TypedSendToWindow,
  TypedTell,
} from '../events/index.ts';
import type { FeatureClient, FeSettingsHandle } from '../fe/index.ts';
import type { NetViews } from '../framework/views.ts';
import type { OwnSecrets } from '../services/secrets.ts';
import type { AppSettings, SettingsHandle } from '../types/index.ts';

type ValueOf<T> = T[keyof T];

// ── The data: `#generated/ears` ──────────────────────────────────────────────

/** The entities a module exports. Only a name that starts with a capital is looked at, so the feature beside them isn't */
export type EntitiesIn<Module> = {
  [Name in keyof Module as Name extends Capitalize<Name & string> ? (Module[Name] extends Entity ? Name : never) : never]: Module[Name];
};
/** The relations, roles and ranks a module exports, as `relations`, `roles` and `ranks` */
export type RelationsIn<Module> = Module extends { readonly relations: infer Relations } ? Relations : {};
export type RolesIn<Module> = Module extends { readonly roles: readonly (infer Role extends string)[] } ? Role : never;
export type RanksIn<Module> = Module extends { readonly ranks: infer Ranks } ? keyof Ranks & string : never;

type WeightedIn<Relations> = ValueOf<{ [Kind in keyof Relations]: Relations[Kind] extends Relation<true> ? Kind : never }>;

/** What a pack's data is checked against: what a stored row is, and what a new one takes, where a default fills in */
export interface PackEarsSchema extends EarsSchema {
  created: EntityShapes;
}

/** The schema of a pack that has these */
export interface SchemaOf<Entities, Relations, Role extends string, Rank extends string> extends PackEarsSchema {
  shapes: { [Name in keyof Entities]: RowOf<Entities[Name]> };
  created: { [Name in keyof Entities]: BaseEntity & NewOf<Entities[Name]> };
  names: keyof Entities & string;
  relKinds: keyof Relations & string;
  weightedKinds: WeightedIn<Relations> & string;
  roles: Role;
  rankIndexes: Rank;
}

type NewRow<D extends PackEarsSchema, E extends string> = CreateFields<D['created'], E> & RowIdentity & ShortCodeIdentity<D['shapes'], E>;

/** What `update` takes for an entity: any of its fields, and `null` to clear one that may be absent */
export type Changes<D extends EarsSchema, E extends string> = {
  [K in WritableField<D['shapes'], E> & keyof ShapeOf<D['shapes'], E>]?:
    | ShapeOf<D['shapes'], E>[K]
    | (K extends OptionalField<D['shapes'], E> ? null : never);
};

/** A pack's data, by the names of its entities */
export interface PackEars<D extends PackEarsSchema> extends Omit<TypedEars<D>, 'create' | 'upsert'> {
  /** Creates an entity. A field with a default may be left out: `create('Prompt', { label }).id()` */
  create<E extends string>(type: EntityNameArg<D['names'], E>, ...row: RowArg<D['created'], E, NewRow<D, E>>): WriteBuilder<E, D>;
  /** Writes a row to the entity that has its `id`, or creates one with it: `create`'s row, and the `id` */
  upsert<E extends string>(type: EntityNameArg<D['names'], E>, row: NewRow<D, E> & { id: EARS.EntityId }): WriteBuilder<E, D>;
  /** Changes the fields given and no other: `update(id, { label })`. `null` clears one that may be absent */
  update<E extends string>(id: EARS.EntityId<E>, changes: Changes<D, E>): WriteBuilder<E, D>;
  afterCommit: typeof afterCommit;
  savepoint: typeof savepoint;
}

// ── The settings: `#generated/settings` ──────────────────────────────────────

/**
 * The settings a feature declares: those its module exports as `settings`, or else the ones in the feature itself. A
 * command that reads its own feature's settings needs the first, since what it answers is part of the feature's type
 */
export type SettingsIn<Module, Id extends string = never> = Module extends { readonly settings: infer Settings }
  ? Settings
  : Module extends { readonly [Name in Id]: infer Declared }
    ? SettingFieldsOf<Declared>
    : {};

/** What the user set, for the backend, by feature and by group of the pack's own, and what the pack keeps secret */
export interface PackSettings<Features, Groups> {
  /** `settingsOf('prompts').get().sort`. The handle can be kept: it answers as they are when it is asked */
  settingsOf<Id extends keyof Features & string>(feature: Id): SettingsHandle<Held<Features[Id]>>;
  packSettingsOf<Id extends keyof Groups & string>(group: Id): SettingsHandle<Held<Groups[Id]>>;
  /** What this pack keeps for itself, a sign-in's token for one: `ownSecrets.get('token')`. No other pack is handed it */
  ownSecrets: OwnSecrets;
}

// ── The features: `#generated/state` and `#generated/events` ─────────────────

type HostSystems = {
  [Ref in keyof HostSystemEvents | keyof HostSystemAsks]: {
    events: Ref extends keyof HostSystemEvents ? HostSystemEvents[Ref] : never;
    asks: Ref extends keyof HostSystemAsks ? NormalizeAsks<HostSystemAsks[Ref]> : {};
  };
};
type HostSurfaces = { [Ref in keyof HostSurfaceEvents]: { events: HostSurfaceEvents[Ref] } };

/** What each surface is sent: by its own system, and by others. Both are what the `Contract` of each says */
type SurfacesOf<SystemContracts, SurfaceContracts> = {
  [Id in keyof SystemContracts | keyof SurfaceContracts]: {
    events:
      | (Id extends keyof SystemContracts ? OutgoingEventsOf<SystemContracts[Id]> : never)
      | (Id extends keyof SurfaceContracts ? SurfaceInboxOf<SurfaceContracts[Id]> : never);
  };
} & HostSurfaces;

/**
 * Everything a pack's code may name: its own features by id, and the host's as `host/<feature>`. What a feature takes,
 * answers and shows is read off the feature.
 */
export interface NetOf<Features, SystemContracts, SurfaceContracts> {
  systems: {
    [Id in keyof Features]: { events: FeatureEvents<Features[Id]>; asks: NormalizeAsks<FeatureAsks<Features[Id]>> };
  } & HostSystems;
  surfaces: SurfacesOf<SystemContracts, SurfaceContracts>;
  views: { [Id in keyof Features]: NetViews<ViewsOf<Features[Id]>> };
}

/**
 * What a machine in the backend may name of it, which is what other machines there take and answer. A command is answered
 * by its feature and a view is followed by windows, so to a machine beside them neither would ever answer.
 */
export interface BackendNetOf<Features, SystemContracts, SurfaceContracts> {
  systems: {
    [Id in keyof Features]: { events: FeatureEvents<Features[Id]>; asks: NormalizeAsks<SystemAsks<Features[Id]>> };
  } & HostSystems;
  surfaces: SurfacesOf<SystemContracts, SurfaceContracts>;
  views: {};
}

/** What a module's flow events carry, each under its name */
export type FlowEventsIn<Module> = Module extends { readonly flowEvents: infer Declared } ? Held<Declared> : {};

/** The parts of a net a pack's sends are read off */
interface AnyNet {
  systems: object;
  surfaces: object;
}
type EventsIn<Side> = { [Id in keyof Side]: Side[Id] extends { events: infer Events extends { type: string } } ? Events : never };

// Matched rather than looked up, so a wrong name is an error at that name, which then lists the right ones
type AsksIn<Side, Id> = Id extends keyof Side ? (Side[Id] extends { asks: infer Asks } ? Asks : never) : never;
type NameIn<Asks, Name> = [Name] extends [keyof Asks] ? Name : keyof Asks & string;
type AskIn<Asks, Name> = [Name] extends [keyof Asks] ? (Asks[Name] extends AskShape ? Asks[Name] : never) : never;
type ProgressOf<Ask> = Ask extends { progress: infer Progress } ? Progress : never;
type Given<Args, Options> = {} extends Args ? [args?: Args, options?: Options] : [args: Args, options?: Options];

/** What a pack sends, to its own features by id and to the host's as `host/<feature>`, and to the user's flows */
export interface PackSends<Net extends AnyNet, FlowEvents extends object = {}> {
  /** To a feature's system, which answers nothing. From the backend or a window */
  tell: TypedTell<EventsIn<Net['systems']>>;
  /**
   * Asks a feature for something it does, a command or what its system answers, and says how that ended. From the
   * backend or a window:
   *
   * ```ts
   * const renamed = await ask('prompts', 'rename', { id, label });
   * if (!renamed.ok) log.warn(renamed.failure.message);
   * ```
   */
  ask<To extends keyof Net['systems'] & string, Name extends string>(
    feature: To,
    name: NameIn<AsksIn<Net['systems'], To>, Name>,
    ...given: Given<AskIn<AsksIn<Net['systems'], To>, Name>['args'], AskOptions<ProgressOf<AskIn<AsksIn<Net['systems'], To>, Name>>>>
  ): Promise<Outcome<AskIn<AsksIn<Net['systems'], To>, Name>['answer'], AskFailure<AskIn<AsksIn<Net['systems'], To>, Name>>>>;
  /** To a surface in every window. From the backend */
  broadcast: TypedSendToSurface<EventsIn<Net['surfaces']>>;
  /** To a surface in one window, by the `client` a handler or a command is given. From the backend */
  sendToWindow: TypedSendToWindow<EventsIn<Net['surfaces']>>;
  /** From a window, to a surface in that same window */
  sendToSurface: TypedSendToSurface<EventsIn<Net['surfaces']>>;
  /**
   * Says that something happened, for the user's flows that start on it. Nothing waits for them, and there may be none.
   * Said in a write, it goes out once that is committed, and not at all when it isn't. From the backend or a window:
   *
   * ```ts
   * emitFlowEvent('thread.created', { thread: id, title });
   * ```
   */
  emitFlowEvent<Name extends keyof FlowEvents & string>(
    name: Name,
    ...carries: {} extends FlowEvents[Name] ? [payload?: FlowEvents[Name]] : [payload: FlowEvents[Name]]
  ): void;
}

// ── A window: `#generated/fe` ────────────────────────────────────────────────

/** The machines of a pack's surfaces, each the default export of its module */
export type MachinesIn<Modules> = {
  [Id in keyof Modules as Modules[Id] extends { readonly default: AnyState } ? Id : never]: Modules[Id] extends {
    readonly default: infer Machine extends AnyState;
  }
    ? Machine
    : never;
};

type FieldsIn<Held> = Held extends readonly unknown[] ? never : Held extends object ? keyof Held & string : never;
/** The fields of `Data` by their names, and those of an object in one by both: `open`, `tabs.active` */
type FieldOf<Data> = Data extends unknown
  ? { [Name in keyof Data & string]-?: Name | `${Name}.${FieldsIn<Data[Name]>}` }[keyof Data & string]
  : never;

/**
 * An entry of the palette, once its surface's `Machine` hears what it sends (`event`, and `released`) and holds the field it
 * asks `when` of. One that doesn't is an error where the entry of the frontend's bundle says so
 */
export type PaletteEntryOf<
  Machine extends AnyState,
  Entry extends { event: EventsOf<Machine>; when?: FieldOf<Value<StateShapeOf<Machine>>['data']> },
> = Entry;

/** What each surface may be opened with: those named by `Own`, and the host's that open */
export type OpenedWith<Own extends string, Net extends AnyNet> = {
  [Id in Own | 'host/settings']: Id extends keyof EventsIn<Net['surfaces']> ? EventsIn<Net['surfaces']>[Id] : never;
};

/** What a pack is to its own components */
export interface WindowParts {
  features: object;
  machines: Record<string, AnyState>;
  settings: object;
  settingsGroups: object;
  opened: object;
}

/** What a pack's components go through, by name */
export interface PackWindow<Parts extends WindowParts> {
  /** What a component has of a feature: `const { view, run, settings } = useFeature('prompts')` */
  useFeature<Id extends keyof Parts['features'] & string>(feature: Id): FeatureClient<Parts['features'][Id]>;
  /** A surface's machine as it is now, and what sends to it: `const { state, send } = useState('threads')` */
  useState: ReturnType<typeof vueBinding<Parts['machines']>>['useState'];
  /** Gives a mounted app the machines `useState` reads. The app does so; a test that mounts a component does it itself */
  provide: ReturnType<typeof vueBinding<Parts['machines']>>['provide'];
  /** A feature's settings, for a component that changes them: `value`, `set({ path, value })`, and `reset()` or `reset(path)` */
  useSettings<Id extends keyof Parts['settings'] & string>(feature: Id): FeSettingsHandle<Held<Parts['settings'][Id]>>;
  usePackSettings<Id extends keyof Parts['settingsGroups'] & string>(group: Id): FeSettingsHandle<Held<Parts['settingsGroups'][Id]>>;
  useAppSettings(): FeSettingsHandle<AppSettings>;
  /** Opens a surface, and hands it `event` once it is there */
  openSurface<Id extends keyof Parts['opened'] & string>(surface: Id, event?: Parts['opened'][Id] | Parts['opened'][Id][]): void;
}
