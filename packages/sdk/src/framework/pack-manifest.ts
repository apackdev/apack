// What a built pack says about itself: `dist/apack.json`. The app lists, draws and checks a pack from this before any of
// its code runs, and then takes the code from the pack's bundles by the names in here.
//
// It is the pack's definition (`@apackdev/sdk/define`) as data, with `true` where that names code: `describePack` makes it.
// What is in the file is written out here and cut from no definition, because programs read it that know nothing of how a
// pack is written: a definition can change without the file, and whoever changes the file does it here.
import type { RelationRules, RowRules } from '../ears/row-rules.ts';
import type { ReferenceSvgElement } from '../define/feature.ts';
import type { PaletteEntry } from '../define/offers.ts';
import type { ParamSchema, ParamsSchema } from '../define/script.ts';
import type { SettingsDefinition } from './settings-definition.ts';

/** What the database holds an entity's rows to, and what a new one starts with */
export interface EntityManifest extends RowRules {
  readonly defaults?: Readonly<Record<string, unknown>>;
}

/** An icon by its name, which the pack's frontend has it under */
export interface Drawn {
  readonly icon: string;
}

/** A surface: what the menu shows, and which modules the frontend has for it */
export interface SurfaceManifest extends Drawn {
  /** Its name in the menu and at the top of its page */
  readonly label: string;
  /** It opens when the app starts */
  readonly default?: true;
  /** Listed until the user hides it, unless `false`: then only once they show it */
  readonly defaultVisible?: boolean;
  /** Among the icons at the bottom of the menu */
  readonly isPinned?: boolean;
  /** What the command palette lists for it */
  readonly palette?: readonly PaletteEntry[];
  readonly options?: { readonly headerClass?: string };
  /** One component is all it is. Every other surface has a machine */
  readonly page?: true;
  /** One component, or one for each of these states */
  readonly canvas?: true | readonly string[];
  readonly panel?: true;
  readonly chat?: true;
  readonly chrome?: true;
  /** The entity types it opens */
  readonly opens?: readonly string[];
}

/** What the text editor's `@` menu offers of a feature, and how a link to one is drawn */
export interface ReferencesManifest {
  readonly types: Readonly<Record<string, Drawn & { readonly category: string; readonly svgElements: readonly ReferenceSvgElement[] }>>;
  readonly categories: Readonly<Record<string, Drawn & { readonly label: string }>>;
}

/** A kind of step it adds to flows: the list of steps and the form of one are drawn from this */
export interface StepManifest extends Drawn {
  readonly label: string;
  readonly description?: string;
  readonly params: ParamsSchema;
  readonly output?: ParamSchema;
}

/** The views a feature may have for the whole window, which follows them by these names. Each is given the feature's system */
export const _WINDOW_VIEWS = ['attention', 'underWay'] as const satisfies readonly (keyof FeatureManifest)[];
export type _WindowView = (typeof _WINDOW_VIEWS)[number];

export interface FeatureManifest {
  readonly description: string;
  readonly designation?: string;
  readonly entities?: Readonly<Record<string, EntityManifest>>;
  /** The relation kinds it declares, with what each holds its links to */
  readonly relations?: Readonly<Record<string, RelationRules & { readonly weighted?: true }>>;
  readonly settings?: SettingsDefinition;
  readonly views?: readonly string[];
  readonly commands?: readonly string[];
  readonly system?: true;
  /** It has these for the whole window, which asks for the first as a command and follows the others as views, by these names */
  readonly search?: true;
  readonly attention?: true;
  readonly underWay?: true;
  readonly surface?: SurfaceManifest;
  readonly services?: readonly string[];
  readonly projections?: readonly string[];
  /** What flows can start on, each with what it carries. Its `title` is what the user reads */
  readonly flowEvents?: Readonly<Record<string, ParamSchema>>;
  readonly references?: ReferencesManifest;
  readonly steps?: Readonly<Record<string, StepManifest>>;
  readonly artifacts?: Readonly<Record<string, Drawn & { readonly fe?: true }>>;
  /** Each asks the user something (`input`) or doesn't, and may have a component and a text for the aside */
  readonly blocks?: Readonly<
    Record<string, { readonly kind?: 'display' | 'input'; readonly generateAsideText?: true; readonly fe?: true }>
  >;
}

/** One kind of content the pack ships compiled, and what the app does with each item of it */
export interface ContentManifest {
  /** The entities its items become */
  readonly entities: readonly string[];
  /** The fields that say which row an item is. `parent` is the item it is in */
  readonly identity: readonly string[];
  /** The relation from a row to each of those in it */
  readonly relKind?: string;
  /** Its items link to files that come with it (`media/<file>`), which are copied to the row's own media */
  readonly media?: true;
}

/**
 * An action or a prompt it ships, whole: the app's lists and forms are drawn from this, and `code` is what the app runs, so
 * a user who edits one starts from what it did
 */
export interface ScriptManifest {
  /** What the pack knows it by. Everywhere else it is `<pack>/<id>` */
  readonly id: string;
  readonly kind: 'action' | 'prompt';
  readonly label: string;
  readonly description?: string;
  /** What the list of scripts groups it under */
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
  readonly settings?: Readonly<Record<string, SettingsDefinition>>;
  readonly scripts?: readonly ScriptManifest[];
  /** What the flows it ships are listed by. Their steps are in its code */
  readonly flows?: readonly { readonly id: string; readonly label: string; readonly description?: string }[];
  readonly content?: Readonly<Record<string, ContentManifest>>;
  /** What each migration changes, by version */
  readonly migrations?: { readonly pack?: Readonly<Record<string, string>>; readonly app?: Readonly<Record<string, string>> };
  /** It ships pages, which are in the folder its build puts them in */
  readonly documents?: true;
  /** It has help articles, which its snapshot holds */
  readonly help?: true;
  /** Languages of script editors, whose types its snapshot holds, each with the names a script has without importing them */
  readonly dsl?: Readonly<Record<string, { readonly globals?: Readonly<Record<string, string>> }>>;
  readonly textEditor?: Readonly<
    Record<string, { readonly extensions?: readonly string[]; readonly popups?: readonly string[]; readonly isSuggestionActive?: true }>
  >;
  /** The places in the app it has a component for */
  readonly appExtensions?: readonly string[];
}
