/**
 * What a pack's backend is to the app once its code runs: the code, by the names its manifest states. Facts a window or a
 * check needs before that, or while the pack is off, are the manifest's (`pack-manifest.ts`), and are in neither twice.
 */

import type { AnyState } from '@apackdev/state';
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import type { BlockDefinition } from '../blocks/types.ts';
import type { ContentWriter } from '../content/writers.ts';
import type { FlowDefinition } from '../define/flow.ts';
import type { ParamSchema } from '../define/script.ts';
import type { StepDefinition } from '../define/step.ts';
import type { ContentApplier } from '../utils/apply-types.ts';
import type { FeatureCommands } from './commands.ts';
import type { ScriptManifest } from './pack-manifest.ts';
import type { ProjectionDefinitions } from './projections.ts';
import type { ViewDefinitions } from './views.ts';

/** A change to stored data that a version needs, and that version as `major.minor.patch` */
export interface PackMigration {
  target: string;
  description: string;
  up: () => void;
}

/** What a version has to look like for data to be moved to it */
export const MIGRATION_TARGET_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * A pack's migrations, by whose versions their targets are. A pack says which: were it told from where the pack came from,
 * the same `0.4.0` would mean the app's release in a pack the app ships and the pack's own in every other.
 */
export interface PackMigrations {
  /** Run against the app's version, for data whose shape follows the app rather than this pack */
  app?: PackMigration[];
  /** Run against this pack's own version */
  pack?: PackMigration[];
}

export type MigrationLine = keyof PackMigrations;

export interface PackLifecycleHooks {
  onInit?: () => void;
  /** One with more to do than it can at once returns a promise of its end, waited for before the data is closed or emptied */
  onShutdown?: () => void | Promise<void>;
}

/** What a pack stores: names, each under itself, and the rules the database holds them to */
export interface PackEARS {
  entities: Record<string, string>;
  relKinds: Record<string, string>;
  roles: Record<string, string>;
  /** What a row of each entity is held to: the fields it needs, what each takes, its indexes and its short code's prefix */
  rowRules?: Record<string, RowRules>;
  /** What a link of each kind that has a rule is held to */
  relationRules?: Record<string, RelationRules>;
  /** The rank indexes, by name */
  ranks?: Record<string, RankDeclaration>;
  /** What a new row of an entity starts with where it doesn't say, by entity type */
  defaults?: Record<string, Readonly<Record<string, unknown>>>;
}

/** The machine of a feature's system. What it takes and answers is read off it (`systemTakes`, `systemAnswers`) */
export type PackSystemLogic = AnyState;

/** One feature of a pack: whatever it has of a system, commands, a surface, a role, services and views */
export interface PackFeature {
  designation?: string;
  /** What the app runs at the feature's ref, `<packId>/<featureId>` */
  system?: PackSystemLogic;
  /** What the feature does when asked, by name. An ask of a name that isn't here goes to the feature's system */
  commands?: FeatureCommands;
  /** It has a surface, so there may be somebody to send to at its ref */
  surface?: true;
  /** The names of the services the feature provides, which `PackRegistration.services` holds */
  services?: readonly string[];
  /** What the app reads for the windows that follow it, and reads again after every commit that could change it */
  views?: ViewDefinitions;
  /** Rows it derives from others */
  projections?: ProjectionDefinitions;
  /** What the feature has flows start on, by name, each with what it carries */
  flowEvents?: Readonly<Record<string, ParamSchema>>;
}

/** What a pack's backend registers with the app. `registrationOf` makes it of a pack's definition and its manifest */
export interface PackRegistration {
  id: string;
  /** Its features by id. The app runs each at `<packId>/<featureId>` */
  features?: Record<string, PackFeature>;
  services?: Record<string, unknown>;
  ears?: PackEARS;
  lifecycle?: PackLifecycleHooks;
  migrations?: PackMigrations;
  /** The kinds of step it adds to flows, by name */
  steps?: Readonly<Record<string, StepDefinition>>;
  blocks?: BlockDefinition[];
  /** The actions and prompts it ships, each by its id in the pack */
  scripts?: readonly ScriptManifest[];
  /** The flows it ships, each by its id in the pack */
  flows?: FlowDefinition[];
  /** How the entities it stores are written from content, where writing their fields isn't enough */
  contentWriters?: Record<string, ContentWriter>;
  /** What writes each kind of content it ships (`contentAppliers`) */
  appliers?: ContentApplier[];
}
