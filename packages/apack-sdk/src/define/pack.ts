// A pack: its features, and what belongs to none of them.
import type { ContentCompilerModule, ContentFieldSpec, ContentTreeSpec } from '../build/content-types.ts';
import type { ContentEditPolicy } from '../content/edit-policy.ts';
import type { ContentWriter } from '../content/writers.ts';
import type { PackChecks } from '../framework/pack-checks.ts';
import type { AnyFeature, SettingFields, SettingsPart } from './feature.ts';
import type { FlowDefinition } from './flow.ts';
import type { ScriptDefinition } from './script.ts';
import { definitionFile, type FilePath } from './source.ts';

/** Settings of the pack as a whole, on a page of their own: `{ title: 'Assistant', fields: { name: text({ default: '' }) } }` */
export interface SettingsGroup<S extends SettingFields = SettingFields> {
  readonly title: string;
  readonly fields: S;
  /** The page in parts. Without one, every field in the order it is declared */
  readonly layout?: readonly SettingsPart<Extract<keyof S, string>>[];
  /** Draws the whole page instead */
  readonly form?: FilePath;
}

/** How a folder or file of a pack's own becomes rows of an entity it stores */
export type ContentFormat = {
  /** The fields that say which row an item is, for an item whose own key finds none */
  readonly identity: readonly string[];
} & (
  | {
      /** A folder of Markdown files, each an item */
      readonly format: 'markdown-tree';
      /** The entity each becomes */
      readonly entity: string;
      /** What each field of the entity holds of a file */
      readonly fields?: Readonly<Record<string, ContentFieldSpec>>;
      /** Folders are items too, each with those in it. Without this only the files at the top are read */
      readonly tree?: ContentTreeSpec;
      /** A folder inside it with the files that the items link to */
      readonly media?: string;
    }
  | {
      /** A JSON file: a list of items as the entity stores them */
      readonly format: 'json';
      /** The entity each becomes, or several where the items say which (`entity`) */
      readonly entity: string | readonly string[];
    }
  | {
      /** Reads it as only this pack can, and answers its items */
      readonly compile: ContentCompilerModule;
      /** The entity each becomes, or several where the items say which (`entity`) */
      readonly entity: string | readonly string[];
    }
);

/** Content the pack ships and the app writes when it is installed or updated */
export interface ContentSource {
  readonly path: FilePath;
  /** What to do with an item the user changed: leave it theirs, or `offer` them the newer version */
  readonly onUserEdit?: ContentEditPolicy;
  readonly format: ContentFormat;
}

/** A change to stored data that a new version needs */
export interface Migration {
  /** What it changes, for whoever reads why it is there */
  readonly description: string;
  /** Changes it. Runs again on every start in development, so it changes only what still needs it */
  up(): void;
}

/** A version, as `major.minor.patch` */
type Version = `${number}.${number}.${number}`;

/** A module whose exports a script editor in the app completes and checks against */
export interface EditorLanguage {
  readonly entry: FilePath;
  /** Names a script has without importing them, each with its type */
  readonly globals?: Readonly<Record<string, string>>;
  /** Packages whose types are written into it */
  readonly inline?: readonly string[];
}

/** How the pack's bundles are made */
export interface PackBuildSettings {
  /** Packages the frontend bundle takes as they are, unread: a large one that is already a bundle */
  readonly opaqueDeps?: readonly string[];
  /** Ships its own copy of `@apackdev/ui` rather than using the app's */
  readonly bundleUi?: boolean;
  /** Code that runs in a thread or process of its own, by the name `workerPath` finds it by */
  readonly workers?: Readonly<Record<string, FilePath>>;
}

/** What the pack adds to the app's text editor. Each module is taken by its default export */
export interface TextEditorParts {
  readonly extensions?: Readonly<Record<string, FilePath>>;
  readonly popups?: Readonly<Record<string, FilePath>>;
  readonly isSuggestionActive?: FilePath;
}

/** Everything a pack may be made of. Its version and license are its `package.json`'s */
export interface PackDefinition<F> {
  /** What the app knows it by, in lower case with dashes */
  id: string;
  /** What a person reads */
  name: string;
  description?: string;
  /** The versions of the app it runs in, as a semver range */
  hostVersion?: string;
  /** Its features by id, in the order of their icons. Each is `src/features/<id>/feature.ts` */
  features: F;
  /** Settings that belong to no one feature, by group */
  settings?: Readonly<Record<string, SettingsGroup>>;
  /** The actions and prompts it ships (`defineAction`, `definePrompt`). To everyone else each is `<pack>/<id>` */
  scripts?: readonly ScriptDefinition[];
  /** The flows it ships (`defineFlow`), each off until the user turns it on */
  flows?: readonly FlowDefinition[];
  /** A folder of pages it ships: Markdown files with front matter. One that the user changes or deletes is theirs from then on */
  documents?: FilePath;
  /** What it ships for the app to write as rows of its own, by a name for each kind */
  content?: Readonly<Record<string, ContentSource>>;
  /** How an entity of the pack's is written from content, where writing its fields isn't enough */
  contentWriters?: Readonly<Record<string, ContentWriter>>;
  /** Changes to stored data, by the version they come with: the pack's own, or the app's */
  migrations?: { readonly pack?: Readonly<Record<Version, Migration>>; readonly app?: Readonly<Record<Version, Migration>> };
  /** A folder of help articles */
  help?: FilePath;
  dsl?: Readonly<Record<string, EditorLanguage>>;
  textEditor?: Readonly<Record<string, TextEditorParts>>;
  /** Components the app shows in places of its own, by place: `welcome` */
  appExtensions?: Readonly<Record<string, FilePath>>;
  build?: PackBuildSettings;
  /** The rules about how code is written that the pack lets itself off */
  checks?: PackChecks;
  /**
   * Runs each time the pack starts, before its migrations and content: when the app opens, when the pack is installed,
   * updated or turned on, and after a reset. It is one unit, so if it throws, nothing it wrote is kept. The pack doesn't run
   * then, Settings says why, and its next start tries again
   */
  onInit?(): void;
  /**
   * Runs when the pack stops: when the app closes, when its data is reset, and when the pack is replaced or turned off.
   * When it still has something to write then, it returns a promise of that, which is waited for before the database is
   * closed or emptied, for as long as anything is being done
   */
  onShutdown?(): void | Promise<void>;
}

/** A pack as it was defined: the default export of its `pack.ts` */
export interface Pack<F = Readonly<Record<string, AnyFeature>>> {
  readonly definition: PackDefinition<F>;
  /** The file that defined it, while a build reads it */
  readonly file?: string;
}

/**
 * A pack, in `pack.ts` at its root:
 *
 * ```ts
 * import { definePack } from '@apackdev/sdk/define';
 * import { prompts } from './src/features/prompts/feature.ts';
 *
 * export default definePack({ id: 'my-pack', name: 'My pack', features: { prompts } });
 * ```
 *
 * Everything the pack is made of is reached from here, so a build reads this one file. Reading it runs it: a module of a
 * pack defines things and does nothing else when it is imported.
 */
export const definePack = <
  const F extends Readonly<Record<string, AnyFeature>>,
  // The settings of each group, which are what its `layout` may name
  G extends Readonly<Record<string, SettingFields>>,
>(
  definition: PackDefinition<F> & { settings?: { readonly [Group in keyof G]: SettingsGroup<G[Group]> } },
): Pack<F> => ({
  definition,
  file: definitionFile(),
});
