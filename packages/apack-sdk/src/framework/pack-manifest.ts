// What a built pack says about itself: `dist/apack.json`. The app lists, draws and checks a pack from this before any of
// its code runs, and then takes the code from the pack's bundles by the names in here.
//
// It is the pack's definition (`@apackdev/sdk/define`) as data, part for part: `describePack` makes it.
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import type { BlockParts, MachineSurface, References, SettingsPart } from '../define/feature.ts';
import type { FlowDefinition } from '../define/flow.ts';
import type { EditorLanguage } from '../define/pack.ts';
import type { ParamSchema, ParamsSchema, ScriptDefinition } from '../define/script.ts';
import type { StepDefinition } from '../define/step.ts';
import type { ContentEditPolicy } from './declaration-types.ts';
import type { SettingsSchema } from './settings-definition.ts';

/** A part of a definition as data: everything it holds, and `true` where it holds code */
export type AsData<T> = T extends (...args: never) => unknown ? true : T extends object ? { readonly [K in keyof T]: AsData<T[K]> } : T;

/** What the database holds an entity's rows to, and what a new one starts with */
export interface EntityManifest extends RowRules {
  readonly defaults?: Readonly<Record<string, unknown>>;
}

export interface SettingsManifest {
  /** What the values are checked against, and the page is drawn from */
  readonly schema: SettingsSchema;
  readonly defaults: Readonly<Record<string, unknown>>;
  /** What the page is called: by the surface of the feature, or else by the feature */
  readonly title: string;
  /** The page in parts. The frontend has each `component` under the path it is named by here */
  readonly layout?: readonly SettingsPart[];
  /** The frontend has a component for the whole page */
  readonly form?: true;
}

/** A surface: what the menu shows, and which modules the frontend has for it */
export interface SurfaceManifest extends AsData<
  Pick<MachineSurface, 'label' | 'icon' | 'default' | 'defaultVisible' | 'isPinned' | 'palette' | 'hotkeys' | 'options'>
> {
  /** One component is all it is. Every other surface has a machine */
  readonly page?: true;
  /** One component, or one for each of these states */
  readonly canvas?: true | readonly string[];
  readonly panel?: true;
  readonly chat?: true;
  readonly chrome?: true;
  readonly fallbackPanel?: Omit<NonNullable<MachineSurface['fallbackPanel']>, 'isShown'>;
  /** The entity types it opens */
  readonly opens?: readonly string[];
}

export interface ReferencesManifest {
  readonly types: References['types'];
  readonly categories: Readonly<Record<string, Omit<References['categories'][string], 'useItems'>>>;
}

/** A kind of step it adds to flows: the list of steps and the form of one are drawn from this */
export interface StepManifest extends Pick<StepDefinition, 'label' | 'icon' | 'description'> {
  readonly params: ParamsSchema;
  readonly output?: ParamSchema;
}

export interface FeatureManifest {
  readonly description: string;
  readonly designation?: string;
  readonly entities?: Readonly<Record<string, EntityManifest>>;
  /** The relation kinds it declares, with what each holds its links to */
  readonly relations?: Readonly<Record<string, RelationRules & { readonly weighted?: true }>>;
  readonly roles?: readonly string[];
  readonly ranks?: Readonly<Record<string, RankDeclaration>>;
  readonly settings?: SettingsManifest;
  readonly views?: readonly string[];
  readonly commands?: readonly string[];
  readonly system?: true;
  /** It has these for the whole window, which asks for the first as a command and follows the second as a view, by these names */
  readonly search?: true;
  readonly attention?: true;
  readonly surface?: SurfaceManifest;
  readonly services?: readonly string[];
  readonly projections?: readonly string[];
  /** What flows can start on, each with what it carries. Its `title` is what the user reads */
  readonly flowEvents?: Readonly<Record<string, ParamSchema>>;
  readonly references?: ReferencesManifest;
  readonly steps?: Readonly<Record<string, StepManifest>>;
  readonly artifacts?: Readonly<Record<string, { readonly icon: string; readonly fe?: true }>>;
  readonly blocks?: Readonly<Record<string, AsData<Omit<BlockParts, 'fe'>> & { readonly fe?: true }>>;
}

/** One kind of content the pack ships compiled, and what the app does with each item of it */
export interface ContentManifest {
  readonly onUserEdit?: ContentEditPolicy;
  /** The entities its items become and what says which row an item is, for all but the SDK's own kinds of content */
  readonly entities?: readonly string[];
  readonly identity?: readonly string[];
  /** The relation that nests one item in another */
  readonly relKind?: string;
  /** Its items link to files that come with it */
  readonly media?: true;
}

/**
 * An action or a prompt it ships, whole: the app's lists and forms are drawn from this, and `code` is what the app runs, so
 * a user who edits one starts from what it did
 */
export interface ScriptManifest extends Pick<ScriptDefinition, 'id' | 'kind' | 'label' | 'description'> {
  readonly category: string;
  readonly params: ParamsSchema;
  readonly output?: ParamSchema;
  /** The body of its `run` (`scriptText`), taken before a release build shortens the pack's code */
  readonly code: string;
}

export interface PackManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly license?: string;
  /** The versions of the app it runs in, as a semver range */
  readonly hostVersion?: string;
  /** By id, in the order of their icons */
  readonly features: Readonly<Record<string, FeatureManifest>>;
  /** Settings no feature owns, by group */
  readonly settings?: Readonly<Record<string, SettingsManifest>>;
  readonly scripts?: readonly ScriptManifest[];
  readonly flows?: ReadonlyArray<Pick<FlowDefinition, 'id' | 'label' | 'description'>>;
  readonly content?: Readonly<Record<string, ContentManifest>>;
  /** The entity types it writes from content in a way of its own */
  readonly contentWriters?: readonly string[];
  /** What each migration changes, by version */
  readonly migrations?: { readonly pack?: Readonly<Record<string, string>>; readonly app?: Readonly<Record<string, string>> };
  /** It ships pages, which are in the folder its build puts them in */
  readonly documents?: true;
  /** It has help articles, which its snapshot holds */
  readonly help?: true;
  /** Languages of script editors, whose types its snapshot holds */
  readonly dsl?: Readonly<Record<string, Omit<EditorLanguage, 'entry' | 'inline'>>>;
  readonly textEditor?: Readonly<
    Record<string, { readonly extensions?: readonly string[]; readonly popups?: readonly string[]; readonly isSuggestionActive?: true }>
  >;
  /** The places in the app it has a component for */
  readonly appExtensions?: readonly string[];
}
