// How a pack is known to the app: what it says of itself, and the code behind that.
export {
  SYSTEM_EVENT_TYPES,
  type DataReplacedBy,
  type HostLifecycleEvents,
  type StateMatchesContract,
  type SystemContract,
} from './define-system.ts';
export type { ArrayChanges, DiffResult } from '../utils/change-detection.ts';
export { isState } from '../state-guard.ts';

// A pack as data, before its code runs and while it is off
export {
  describePack,
  frontendModulesOf,
  hasFrontend,
  iconsOf,
  PackDefinitionError,
  type FrontendModule,
  type PackPackage,
} from './describe.ts';
export { _manifestProblems } from './manifest-problems.ts';
export {
  _WINDOW_VIEWS,
  type _WindowView,
  type ContentManifest,
  type EntityManifest,
  type FeatureManifest,
  type PackManifest,
  type ReferencesManifest,
  type ScriptManifest,
  type StepManifest,
  type SurfaceManifest,
} from './pack-manifest.ts';
export { _appSettingsDefinition } from '../define/app-settings.ts';
export { _withDefinitionFiles } from '../define/source.ts';
export { scriptText } from '../define/script-text.ts';
export {
  featuresPart,
  oneOwnerEach,
  onPackCatalogChanged,
  ownerOf,
  type CatalogPack,
  type Declared,
  type DslDefinitions,
  type PackCatalogView,
} from './pack-catalog.ts';
export { ALLOWABLE_PACK_CHECKS, type AllowablePackCheck, type PackChecks } from './pack-checks.ts';
export type { SettingsDefinition, SettingsSchema, SettingsProblem, SettingsValidator } from './settings-definition.ts';
export { _settingsJsonProblems } from './settings-json.ts';
export { getSettingsCatalog, type SettingsCatalog } from './pack-settings.ts';
export { getPackHelp, type HelpDocument, type HelpArticle, type HelpCatalog, type HelpTarget } from './pack-help.ts';
export type { PackContentPreview, PackContentPreviewItem } from './preview-types.ts';
export {
  _parseContentIndex,
  CONTENT_INDEX_FILE,
  contentFile,
  type ContentIndex,
  type ContentIndexEntry,
} from '../content/content-index.ts';

// The code of a pack that is on
export { _packEARS, registrationOf } from './registration.ts';
export {
  MIGRATION_TARGET_PATTERN,
  type MigrationLine,
  type PackRegistration,
  type PackFeature,
  type PackSystemLogic,
  type PackLifecycleHooks,
  type PackEARS,
  type PackMigration,
  type PackMigrations,
} from './pack-registration.ts';
export type { CommandAsk, CommandScope, FeatureCommand, FeatureCommands, Refusals } from './commands.ts';
export { getFlowEvents, getShippedDocuments, getShippedFlows, getShippedScripts, getShippedSteps } from './shipped.ts';
export { systemAnswers, systemTakes } from './system-takes.ts';
export type { ProjectionDefinition, ProjectionDefinitions } from './projections.ts';
export {
  viewKey,
  type NetView,
  type NetViews,
  type ViewArgs,
  type ViewDefinitions,
  type ViewRead,
  type ViewRequest,
  type ViewResult,
  type ViewUpdate,
  type WatchedElsewhere,
} from './views.ts';

export { formatReferenceHref, parseReferenceHref, type ReferenceTarget } from './reference-link.ts';
