// Features: what a pack does, each in one file. A feature's file says what it stores, what its pages read and what they
// may ask it to do, so an editor completes the names wherever they are used and a wrong one doesn't compile.
import type { AnyState, Shape, ShapeOf, State, Value } from '@apackdev/state';
import type { RankDeclaration } from '@elmdb/ears';
import type { BlockBEFacet } from '../blocks/types.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '../events/index.ts';
import type { CommandAsk, CommandScope } from '../framework/commands.ts';
import type { StepDSLMeta } from '../framework/declaration-types.ts';
import type { HostLifecycleEvents } from '../framework/define-system.ts';
import type { ProjectionDefinitions } from '../framework/projections.ts';
import type { ReferenceSvgElement } from '../framework/reference-declaration.ts';
import type { StepBuildFacet, StepNodeConfig, StepNodeFacet, StepRuntimeFacet, TriggerFacet } from '../steps/types.ts';
import type { SdkEntityShapes } from '../types/sdk-entities.ts';
import type { Entity, Relation } from './entity.ts';
import type { Field, Held, Simplify } from './fields.ts';
import type { IconName } from './icon.ts';
import type { AttentionItem, PaletteEntry, SearchArgs, SearchHit } from './offers.ts';
import { definitionFile, type FilePath } from './source.ts';

// Written as methods: a function of any one object is taken then, and one whose argument has no type is told so where
// its name is first read
type View = { read(args: object): unknown }['read'];
type Command = { run(args: object, scope: CommandScope): unknown }['run'];
export type Views = Readonly<Record<string, View>>;
export type Commands = Readonly<Record<string, Command>>;

/** What a feature has flows start on, by name, each with what it carries (`object`) */
export type FlowEvents = Readonly<Record<string, Field<object, false, boolean>>>;

/** Settings always have a value, so a field without a default isn't one, unless it may be absent */
export type SettingFields = Readonly<Record<string, Field<unknown, true, boolean> | Field<unknown, boolean, true>>>;

/**
 * One part of a settings page: some of the fields, or a component of the pack's own for what fields can't draw. The settings
 * such a component draws are its `fields`: the page draws them nowhere else, and a search finds the part by them
 */
export type SettingsPart<K extends string = string> =
  | { readonly title?: string; readonly fields: readonly K[] }
  | { readonly title?: string; readonly component: FilePath; readonly fields?: readonly K[] };

/** What every surface says, whatever draws it */
interface SurfaceText<Entry extends string> {
  /** Its name in the menu and at the top of its page */
  label: string;
  icon: IconName;
  /** Opens when the app starts. One surface of a pack may say so */
  default?: true;
  /** Listed until the user hides it, unless `false`: then only once they show it */
  defaultVisible?: boolean;
  /** Among the icons at the bottom of the menu */
  isPinned?: boolean;
  /** What the command palette lists for it. Choosing one opens the surface, unless it works `everywhere`, and sends it the event */
  palette?: readonly PaletteEntry<Entry>[];
  options?: { readonly headerClass?: string };
}

/** A surface that is one component. The shell keeps where it is (`usePlace`), so it needs no machine */
export interface PageSurface<Opens extends string = string, Entry extends string = string> extends SurfaceText<Entry> {
  /** The component: `./page.vue` */
  page: FilePath;
  /** As every surface's, but none can say `when` it applies: what a page holds is its components' */
  palette?: readonly (PaletteEntry<Entry> & { readonly when?: never })[];
  /**
   * The entity types it opens, from a link anywhere in the app. Each has the place named after it: with `['Prompt']`, a
   * link to a prompt goes where `place.at('Prompt')` answers its `{ id }`
   */
  opens?: readonly Opens[];
}

/** A surface a machine drives. Every module here is taken by its default export */
export interface MachineSurface<Opens extends string = string, Entry extends string = string> extends SurfaceText<Entry> {
  /** The surface's `@apackdev/state` machine */
  state: FilePath;
  /** What fills the page: a component, or one for each of the machine's top-level states */
  canvas: FilePath | Readonly<Record<string, FilePath>>;
  /** What is drawn beside it */
  panel?: FilePath;
  /** What is drawn in the app's chat column */
  chat?: FilePath;
  /** Its breadcrumbs and context menu, by state (`SurfaceChrome`) */
  chrome?: FilePath;
  /** The entity types it opens, from a link anywhere in the app: its machine hears `OPEN_ENTITY`, with the `id` */
  opens?: readonly Opens[];
  /** The feature's settings that hold a shortcut, each by its name in `hotkeys`. A `global` one works in every surface */
  hotkeys?: readonly { readonly action: string; readonly global?: boolean }[];
  /** Offers its `panel` beside surfaces that have none, while `isShown` answers true of its state */
  fallbackPanel?: { readonly label: string; readonly toggle: { readonly type: string }; readonly isShown: FilePath };
}

/** Either kind, with no part of the other: what one ignores is a mistake at the line that says it */
type AnySurface<Opens extends string, Entry extends string> =
  | (PageSurface<Opens, Entry> & { [Part in Exclude<keyof MachineSurface, keyof PageSurface>]?: never })
  | (MachineSurface<Opens, Entry> & { page?: never });

/** What the text editor's `@` menu offers of this feature, and how a link to one is drawn */
export interface References {
  readonly types: Readonly<
    Record<string, { readonly category: string; readonly icon: IconName; readonly svgElements: readonly ReferenceSvgElement[] }>
  >;
  /** `useItems` default-exports a composable that answers the category's items */
  readonly categories: Readonly<Record<string, { readonly label: string; readonly icon: IconName; readonly useItems: FilePath }>>;
}

/** One kind of step in a flow, or one kind of thing that starts one (`trigger`) */
export interface StepParts {
  /** What a new node of it is called and starts with */
  node: StepNodeFacet;
  /** Between a flow's source and its nodes */
  build?: StepBuildFacet;
  runtime?: StepRuntimeFacet;
  /** It starts a flow rather than being one of its steps */
  trigger?: TriggerFacet;
  dsl?: StepDSLMeta;
  /** How the flow editor draws it */
  fe: {
    readonly nodeConfig: Omit<StepNodeConfig, 'icon'> & { readonly icon: IconName };
    readonly colorKey?: string;
    readonly components?: { readonly node?: FilePath; readonly form?: FilePath };
    /** A `StepLayoutDescriptor`, for a node that isn't one input and one output */
    readonly layout?: FilePath;
    readonly handlePrefix?: string;
  };
}

/** One kind of artifact, and the component that shows one */
export interface ArtifactParts {
  icon: IconName;
  fe?: FilePath;
}

/** One kind of message block: `display` unless it asks the user something (`input`) */
export interface BlockParts extends BlockBEFacet {
  kind?: 'display' | 'input';
  fe?: FilePath;
}

/** The file something was defined in, while a build reads it */
interface Defined {
  readonly file?: string;
}
export type Step = StepParts & Defined;
export type Artifact = ArtifactParts & Defined;
export type Block = BlockParts & Defined;

/** A step in a file of its own, so its paths are from there: `steps: { stamp }` lists it in the feature that owns it */
export const defineStep = (step: StepParts): Step => ({ ...step, file: definitionFile() });

/** Artifacts in a file of their own: `artifacts` of the feature that owns them takes what this returns */
export const defineArtifacts = <const K extends string>(artifacts: Readonly<Record<K, ArtifactParts>>): Readonly<Record<K, Artifact>> =>
  inThisFile(artifacts);

/** Message blocks in a file of their own: `blocks` of the feature that owns them takes what this returns */
export const defineBlocks = <const K extends string>(blocks: Readonly<Record<K, BlockParts>>): Readonly<Record<K, Block>> =>
  inThisFile(blocks);

function inThisFile<K extends string, T extends object>(parts: Readonly<Record<K, T>>): Readonly<Record<K, T & Defined>> {
  const file = definitionFile();
  return Object.fromEntries(Object.entries<T>(parts).map(([name, part]) => [name, { ...part, file }])) as Record<K, T & Defined>;
}

/** Where its system is and what it holds, for a feature that has one */
type SystemValue<M> = M extends AnyState ? Value<ShapeOf<M>> : {};

/** Everything a feature may be made of. Only `description` is asked for */
export interface FeatureDefinition<
  E,
  S,
  V,
  C,
  M,
  X,
  Entry extends string = string,
  Setting extends string = string,
  Opens extends string = string,
> {
  /** What it is for, in a few words */
  description: string;
  /** What it stores, by type name (`entity`). Each is exported under that name from `entities.ts`, or from this file */
  entities?: E;
  /** The kinds of link it makes between entities (`relation`), and the roles it gives them */
  relations?: Readonly<Record<string, Relation>>;
  roles?: readonly string[];
  /** Orders entities by how linked they are, for `query(type).ranked(name)` */
  ranks?: Readonly<Record<string, RankDeclaration>>;
  /** What the user can set, each with what it starts as. The settings page is drawn from these, and goes by the surface's label */
  settings?: S;
  /** The settings page in parts, in this order. Without one, every setting in the order it is declared */
  settingsLayout?: readonly SettingsPart<Setting>[];
  /** Draws the whole settings page instead: a component using `useSettings` */
  settingsForm?: FilePath;
  /**
   * What its pages read, live: each is read again after a write that changes its answer. A view only reads the
   * database, takes one object of plain data, and answers `null` rather than nothing.
   */
  views?: V;
  /**
   * What it does when asked, each a function of one object. A plain function is one unit: if it throws, a refusal
   * included, nothing it wrote is kept. An `async` one opens a unit for each write (`transact`).
   *
   * What it returns is the answer. `throw refuse('taken', 'That name is taken')` says no, in words for the user.
   */
  commands?: C;
  /**
   * A machine, for what goes on over time: its `answers` are asked exactly as commands are. When what it ends still has
   * something to write, the cleanup its `setup` returns returns a promise of that: an app that closes waits for it before
   * it closes the database, for as long as anything is being done.
   */
  system?: M;
  /**
   * What the search across everything finds here, best first; with no text yet, what was used last, or nothing. Every feature
   * is asked at once and shown as it answers, so a slow one keeps nobody waiting. It is asked as a command is: `signal`
   * aborts once the person has typed on.
   */
  search?(args: SearchArgs, scope: CommandScope): readonly SearchHit[] | Promise<readonly SearchHit[]>;
  /**
   * What needs the person here, live as a view is: read again after a write that changes its answer and, for a feature with
   * a `system`, after a change to that. An item goes when this no longer lists it, and never because it was opened. A
   * feature that can't say yet, as while its system starts, answers `undefined`: what it listed before stays until it can.
   */
  attention?(system: SystemValue<M>): readonly AttentionItem[] | undefined;
  /** Its place in the app's menu, and what draws it */
  surface?: AnySurface<Opens, Entry>;
  /** The part it plays for the app, which finds it by this rather than by name: `{ role: 'brain' }` */
  designation?: string;
  /** What the user's own scripts call as `services.<name>`. Code in the pack imports what it needs instead */
  services?: X;
  /** Rows it keeps in step with other rows, whoever writes those */
  projections?: ProjectionDefinitions;
  /**
   * What happens here that a user's flows can start on, each by its name in the app and what it carries. `flow-events.ts`
   * beside this file exports them under this name, and `emitFlowEvent` (`#generated/events`) says that one happened:
   *
   * ```ts
   * export const flowEvents = {
   *   'thread.created': object({ thread: id('Thread'), title: text() }, { label: 'A thread was created' }),
   * };
   * ```
   */
  flowEvents?: FlowEvents;
  references?: References;
  /** The kinds of step it adds to flows, and the kinds of artifact and message block it shows */
  steps?: Readonly<Record<string, Step>>;
  artifacts?: Readonly<Record<string, Artifact>>;
  blocks?: Readonly<Record<string, Block>>;
}

/** A feature as it was defined. `typeof prompts` is what types everything that uses it */
export interface Feature<E = {}, S = {}, V = {}, C = {}, M = undefined, X = {}, Entry extends string = string> extends Defined {
  readonly definition: FeatureDefinition<E, S, V, C, M, X, Entry>;
}

/** Any feature, where its parts are read as data */
export type AnyFeature = Feature<
  Readonly<Record<string, Entity>>,
  SettingFields,
  Views,
  Commands,
  AnyState | undefined,
  Readonly<Record<string, unknown>>
>;

/**
 * One feature of a pack, in `src/features/<id>/feature.ts`, exported under its id and listed in `pack.ts`.
 *
 * ```ts
 * export const prompts = defineFeature({
 *   description: 'Prompt templates',
 *   entities: { Prompt },
 *   settings: { sort: choice({ options: { name: 'Name', changed: 'Last changed' }, default: 'name', label: 'Order' }) },
 *   views: {
 *     all: () => query('Prompt').pickAll(),
 *     byId: ({ id }: { id: IdOf<'Prompt'> }) => query.ids(id).pickOne() ?? null,
 *   },
 *   commands: {
 *     add: ({ label }: { label: string }) => create('Prompt', { label }).id(),
 *     rename: ({ id, label }: { id: IdOf<'Prompt'>; label: string }, { refuse }: CommandScope<'not-found'>) => {
 *       if (!query.ids(id).exists()) throw refuse('not-found', 'That prompt was deleted');
 *       update(id, { label });
 *     },
 *   },
 *   surface: { label: 'Prompts', icon: 'Sparkle', page: './page.vue' },
 * });
 * ```
 *
 * Its page then has `useFeature('prompts')`: `view.byId({ id })`, `run.rename({ id, label })` and `settings.sort`.
 */
export function defineFeature<
  // `V` and `C` have no default: with one, TypeScript no longer types the parameters of a command written in place
  V extends Views,
  C extends Commands,
  E extends Readonly<Record<string, Entity>> = {},
  S extends SettingFields = {},
  M extends AnyState | undefined = undefined,
  X extends Readonly<Record<string, unknown>> = {},
  Entry extends string = never,
>(
  // A settings page shows the feature's own settings, and a surface opens its own entities or the SDK's
  definition: FeatureDefinition<E, S, V, C, M, X, Entry, keyof NoInfer<S> & string, (keyof NoInfer<E> | keyof SdkEntityShapes) & string>,
): Feature<E, S, V, C, M, X, Entry> {
  return { definition, file: definitionFile() };
}

/**
 * The machine of a feature that has one, typed by its `Contract`: what it takes from others, and what it answers.
 *
 * ```ts
 * // src/features/threads/be/system.ts
 * export const threadsSystem: SystemOf<Contract> = state<{ data: ThreadsData }, Events, Asks>()({ … });
 * ```
 *
 * A machine that takes or answers other things than its contract says doesn't compile. What the machines it starts report
 * to it is the contract's `internal`, which no one else can send. Saying it here also means the features this one uses can
 * be typed without reading the machine that uses them. `S` is the machine's own shape, for code that reads its data.
 */
export type SystemOf<C, S extends Shape = Shape> = State<
  S,
  IncomingOnlyEventsOf<C> | InternalEventsOf<C> | HostLifecycleEvents,
  NormalizeAsks<ContractAsks<C>>
> & { readonly [TAKES]?: { readonly events: IncomingOnlyEventsOf<C> } };

/** What others may send a machine, on its type alone: its events are those and what it starts reports */
declare const TAKES: unique symbol;

type InternalEventsOf<C> = C extends { internal: infer Events extends { type: string } } ? Events : never;

// ── What a feature is, as types ──────────────────────────────────────────────
//
// No parameter here is constrained, and none is indexed before it is matched: either would have TypeScript work out every
// feature of a pack to check one name, and two features that use each other would then have no type at all.

type SystemAsks<M> = M extends State<infer _S, infer _E, infer A, infer _G> ? A : {};
/** What was given, or nothing: where none was, TypeScript infers the constraint, which has every name */
type Given<T> = string extends keyof T ? {} : T;

/** The settings a feature declares, as fields */
export type SettingFieldsOf<F> = [F] extends [Feature<infer _E, infer S, infer _V, infer _C, infer _M, infer _X>] ? S : {};

/** What a feature's settings hold: `SettingsOf<typeof prompts>` */
export type SettingsOf<F> = Held<SettingFieldsOf<F>>;

/** What a feature can be asked, by name: its commands, and what its system answers */
export type FeatureAsks<F> = [F] extends [Feature<infer _E, infer _S, infer _V, infer C, infer M, infer _X>]
  ? Simplify<SystemAsks<M> & { [N in keyof Given<C>]: CommandAsk<Given<C>[N]> }>
  : never;

/** The events a feature's system takes from others. Those the app sends every system are its alone to send */
export type FeatureEvents<F> = [F] extends [Feature<infer _E, infer _S, infer _V, infer _C, infer M, infer _X>]
  ? M extends { readonly [TAKES]?: { readonly events: infer Taken } }
    ? Taken
    : M extends State<infer _Shape, infer E, infer _A, infer _G>
      ? Exclude<E, HostLifecycleEvents>
      : never
  : never;

/** A feature's views, by name */
export type ViewsOf<F> = [F] extends [Feature<infer _E, infer _S, infer V, infer _C, infer _M, infer _X>] ? Given<V> : never;

/** What its surface lists in the palette, by the `id` of each entry */
export type PaletteIdsOf<F> = [F] extends [Feature<infer _E, infer _S, infer _V, infer _C, infer _M, infer _X, infer Entry>]
  ? Entry
  : never;

/** What a feature gives the user's scripts, by name */
export type ServicesOf<F> = [F] extends [Feature<infer _E, infer _S, infer _V, infer _C, infer _M, infer X>] ? X : never;
