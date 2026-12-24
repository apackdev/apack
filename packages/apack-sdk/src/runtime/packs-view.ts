// What the registered packs contributed, as the SDK reads it. The app that registers them owns the data (host's
// createPackRegistry and createFePackRegistry) and binds read-only views: HostRuntime.packs in a backend process,
// FeHostRuntime.packs (FePackRegistryView, fe-host.ts) in the renderer.
import type { FlowDefinition, PackStep } from '../define/flow.ts';
import type { ParamSchema } from '../define/script.ts';
import type { StepDefinition } from '../define/step.ts';
import type { ScriptManifest } from '../framework/pack-manifest.ts';
import type { ProjectionDefinition } from '../framework/projections.ts';
import type { FeatureRef } from '../ids/refs.ts';
import type { CatalogPack } from '../framework/pack-catalog.ts';
import type { BlockDefinition } from '../blocks/types.ts';
import type { ContentWriter } from '../content/writers.ts';
import type { ContentApplier } from '../utils/apply-types.ts';
import type { SettingsCatalog } from '../framework/pack-settings.ts';
import type { HelpCatalog } from '../framework/pack-help.ts';
import { _isBackendHostBound, _boundBackendHost } from './backend-port.ts';
import { _isFeHostBound, boundFeHost } from './fe-host.ts';

/** Entity types, relation kinds and roles by the name they're declared under (their EARS constants) */
export interface EarsNames {
  entities: Record<string, string>;
  relKinds: Record<string, string>;
  roles: Record<string, string>;
}

/** What backend and frontend code both look up in the registered packs */
export interface PackExtensionsView {
  /** The id of the system (backend) or surface (frontend) that plays a role */
  designation(role: string): FeatureRef | undefined;
}

/** The registered packs, read-only: what the SDK looks up in them in a backend process */
export interface PackRegistryView extends PackExtensionsView {
  /** What every pack says of itself, those that are switched off too */
  catalogPacks(): readonly CatalogPack[];
  block(type: string): BlockDefinition | undefined;
  blocks(): BlockDefinition[];
  /** Every registered pack's services, by name */
  getRegisteredServices(): Record<string, unknown>;
  /** The actions and prompts the registered packs ship, each by `<pack>/<id>` */
  scripts(): ReadonlyMap<string, ScriptManifest>;
  /** The flows the registered packs ship, each by `<pack>/<id>` */
  flows(): ReadonlyMap<string, FlowDefinition>;
  /** The kinds of step the registered packs add to flows, each by `<pack>/<name>` */
  steps(): ReadonlyMap<PackStep['type'], StepDefinition>;
  /** The folder of the pages that each registered pack ships, by the pack's id: nothing for one that ships none */
  documents(): ReadonlyMap<string, string | undefined>;
  /** What the registered packs have flows start on, each by its name, with what it carries */
  flowEvents(): ReadonlyMap<string, ParamSchema>;
  /** Every registered feature's projections, with the name each is known by */
  projections(): ReadonlyArray<{ name: string; projection: ProjectionDefinition }>;
  /** The refs of every registered system, the host's included */
  systemIds(): readonly FeatureRef[];
  /** The refs of every registered surface, the host's included */
  surfaceIds(): readonly FeatureRef[];
  /** The content writers registered for an entity type */
  contentWriters(entity: string): ContentWriter | undefined;
  /** Where a registered pack's build has the bundle of a worker */
  workerFile(packId: string, name: string): string;
  /** A registered pack's appliers */
  appliers(packId: string): readonly ContentApplier[];
  settingsCatalog(): SettingsCatalog;
  onCatalogChanged(listener: () => void): () => void;
  /** The surfaces whose pack says whether the menu shows them before the user says so */
  surfaceDefaults(): Readonly<Record<string, boolean>>;
  help(): HelpCatalog;
  /** The entity types, relation kinds and roles of the app and of every registered pack, by the name each declares them under */
  earsNames(): EarsNames;
  /**
   * The entity type a short code belongs to, from the prefixes the registered packs declare: `THR-41` →
   * `Thread`. Undefined for a code that isn't `<prefix>-<n>` or whose prefix no registered type numbers with. Find the
   * entity with the typed query, `query(type).where('shortCode', code)`, which the value index answers
   */
  entityTypeOfShortCode(code: string): string | undefined;
}

/**
 * @internal The registered packs' extensions: the frontend's in the renderer, the backend's elsewhere. Throws,
 * naming bindHost and bindFeHost, when neither is bound.
 */
export function _boundPackExtensions(): PackExtensionsView {
  if (_isFeHostBound()) return boundFeHost().packs;
  if (_isBackendHostBound()) return _boundBackendHost().packs;
  throw new Error(
    'No host is bound, so no registered packs to look up: the app binds one at boot with bindHost(runtime) from '
      + '@apackdev/sdk/runtime (the renderer with bindFeHost(runtime)), and unit tests with startTestRuntime() from @apackdev/sdk/testing',
  );
}
