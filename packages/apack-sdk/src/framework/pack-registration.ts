/**
 * Pack Registration Types
 *
 * Contract that packs use to declare what they contribute to the host.
 * The host (API) owns the mutable registry; packs only reference these types.
 */

import type { AnyState } from '@apackdev/state';
import type { RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import type { FlowDefinition } from '../define/flow.ts';
import type { ParamSchema } from '../define/script.ts';
import type { StepDefinition } from '../define/step.ts';
import type { FeatureCommands } from './commands.ts';
import type { ScriptManifest } from './pack-manifest.ts';

/** A versioned change: declared target/description with a checked executable function. */
export interface PackMigration {
  target: string;
  description: string;
  up: () => void;
}

/**
 * A pack's migrations, split by the version line their targets are on.
 *
 * **A bare version does not say what it is a version of**, which is the fact this shape supplies. The
 * alternative is a runner deciding from the pack's provenance — a pack the app ships compared against
 * apack's version, everyone else's against their own — under which the same `0.4.0` means two things
 * and a pack replacing a shipped one inherits the wrong line.
 */
export interface PackMigrations {
  /** Run against apack's version, for data whose shape follows the app rather than this pack */
  app?: PackMigration[];
  /** Run against this pack's own `version` */
  pack?: PackMigration[];
}

/**
 * The pack's lifecycle hooks: code the app runs for it, and nothing else.
 *
 * **A registration carries code; the manifest and the compiled builds carry facts.** So nothing here
 * describes a pack's content: which keys it writes is `content.json`'s, where its compiled content is follows
 * from where the pack is installed, and what an apply leaves alone the applier decides from the rows — an
 * unchanged hash, an edited row, one the user deleted. A fact put here is a second account of one of those.
 */
export interface PackLifecycleHooks {
  onInit?: () => void;
  /** One with more to do than it can at once returns a promise of its end, waited for before the data is closed or emptied */
  onShutdown?: () => void | Promise<void>;
}

export interface PackEARS {
  entities: Record<string, string>;
  relKinds: Record<string, string>;
  roles: Record<string, string>;
  /**
   * What each of the pack's entities' created rows is held to: the fields the engine refuses a created row without,
   * read off its shape, and the prefix it numbers a short code with, from its manifest entry's `shortCode`; none when absent
   */
  rowRules?: Record<string, RowRules>;
  /** What each of the pack's relation kinds that declares a rule holds its edges to (`data.relations`); none when absent */
  relationRules?: Record<string, RelationRules>;
  /** The rank indexes the pack declares, by name (`data.ranks`); none when absent */
  ranks?: Record<string, RankDeclaration>;
  /** What a new row of an entity starts with where it doesn't say, by entity type; none when absent */
  defaults?: Record<string, Readonly<Record<string, unknown>>>;
}

/** A feature backend system's executable logic: a `@apackdev/state` `State`. */
export type PackSystemLogic = AnyState;

/** A feature's backend system, which the app runs at the feature's ref, `<packId>/<featureId>` */
export interface PackFeatureSystem {
  machine: PackSystemLogic;
  /** Declared incoming events plus the SDK lifecycle protocol; private machine handlers do not define an inbox. */
  receives: readonly string[];
  /**
   * The asks it answers, each with the kinds its contract says it may be refused as. A pack built by `apack pack build`
   * carries these in its compiled event contracts, which is what the app reads; a native registration says them here.
   */
  asks?: Readonly<Record<string, readonly string[]>>;
}

/** What the backend knows of a feature's surface: the event types it receives, which the app checks a send against */
export interface PackFeatureSurface {
  /**
   * Generated from its own feature's system's outgoing events and every audience of the inbox the surface's
   * `Contract` declares. One flat list: a passing check means the event's shape was accepted, not that this sender
   * was allowed to send it. `Message.by` is a label the generated sends give, not a claim the bus checks —
   * `docs/archive/goals/goal-sender-enforced-audiences.md` says why.
   */
  receives: readonly string[];
}

/** One feature of a pack: whatever it has of a system, commands, a surface, a role, services, settings and views */
export interface PackFeature {
  designation?: string;
  system?: PackFeatureSystem;
  /** What the feature does when asked, by name. An ask of a name that isn't here goes to the feature's system */
  commands?: FeatureCommands;
  surface?: PackFeatureSurface;
  /** The keys of the services the feature provides, which `PackRegistration.services` holds */
  services?: readonly string[];
  /** The feature's default settings (apack.json `features.<id>.settings`) */
  settings?: import('./settings-definition.ts').SettingsDefinition;
  /** The feature's views (apack.json `features.<id>.views`), which the host runs for the windows subscribed to them */
  views?: import('./views.ts').ViewDefinitions;
  /** The feature's projections (apack.json `features.<id>.projections`): rows it derives from others */
  projections?: import('./projections.ts').ProjectionDefinitions;
  /** What the feature has flows start on, by name, each with what it carries */
  flowEvents?: Readonly<Record<string, ParamSchema>>;
}

export interface PackRegistration {
  id: string;
  /** Generated bindings identify their declaration data; trusted host registrations have no installed build. */
  declarationRevision?: string;
  /**
   * The pack's features by id. The app runs each at `<packId>/<featureId>` and derives the rest from here:
   * the systems it starts and the events each accepts, the surfaces and what each receives, the roles.
   */
  features?: Record<string, PackFeature>;
  services?: Record<string, unknown>;
  /** Generated runtime service binding; the host supplies accepted caller authority and records its revocation. */
  bindServices?: (access: import('../services/pack-service-access.ts').PackServiceAccess) => () => void;
  ears?: PackEARS;
  /** The pack's repositories by name (apack.json `features[].repositories`), registered with the app's engine */
  repositories?: Record<string, unknown>;
  lifecycle?: PackLifecycleHooks;
  /**
   * The pack's migrations by version line, mirroring `apack.json`'s two maps: `app` runs against
   * apack's version, `pack` against this pack's own. Nested rather than two sibling fields so one
   * concept stays one key — and because `appMigrations` is already the host's own list of them.
   */
  migrations?: PackMigrations;
  /** The kinds of step the pack adds to flows, by name */
  steps?: Readonly<Record<string, StepDefinition>>;
  artifacts?: import('../artifacts/types.ts').ArtifactDefinition[];
  blocks?: import('../blocks/types.ts').BlockDefinition[];
  /** The actions and prompts the pack ships, each by its id in the pack */
  scripts?: readonly ScriptManifest[];
  /** The flows the pack ships, each by its id in the pack */
  flows?: FlowDefinition[];
  /** Content writers for the entity types this pack owns (apack.json `content.writers`) */
  contentWriters?: Record<string, import('../content/writers.ts').ContentWriter>;
  /** The pack's appliers, one per content key (apack.json `content.sources`), which `importCompiledContent` runs for the pack's compiled content */
  appliers?: import('../utils/apply-types.ts').ContentApplier[];
  dependencies?: Record<string, string>;
  /** Pack-owned preference groups declared inline in extensions.settings. */
  settings?: Record<string, import('./settings-definition.ts').SettingsDefinition>;
}
