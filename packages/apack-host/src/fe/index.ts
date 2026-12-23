// What `@apackdev/host/fe` offers a frontend: the things a window needs that aren't a feature's — the registered pack
// frontends, the client's contract, a window's migrations, the ports the renderer implements — and, below, each
// host feature's frontend. The features' halves are named here rather than each keeping a `public.ts` of its own:
// this is the package's export surface, which is why naming a feature's frontend from here is not the crossing
// `check:specifiers` refuses. A feature's modules are otherwise its own, exactly as a pack's are.
import { vueBinding } from '@apackdev/state/vue';
import { HOST_PACK_ID, resolveName } from '@apackdev/sdk/ids';
import type { ShellState } from '../features/application/fe/machine.ts';
import type packsMachineRef from '../features/packs/fe/machine.ts';
import type settingsMachineRef from '../features/settings/fe/machine.ts';

export type { Surface } from '@apackdev/sdk/fe';
export { createFePackRegistry, type FePackRegistry, type PreparedFrontend } from './pack-store.ts';
export { HOST } from '../refs.ts';
export { hostState, type HostNet } from '../state.ts';
export { hostDeclaration, hostSurfaceDeclarations } from '../features/declaration.ts';
export type { PackFERegistration } from '@apackdev/sdk/fe';
export { describeFailure, type ShellClient, type ShellConnection, type ShellFailure } from './client.ts';
export type { LoadedPackEntry } from '../packs/layout-types.ts';
export { runWindowStorageMigrations, type WindowStorageMigration, type WindowStorage } from './window-storage/index.ts';
export type { ShellPackFrontends } from './pack-frontends.ts';

// The app shell (`features/application/fe/`)
export { createShell, type ShellRuntime } from '../features/application/fe/shell.ts';
export { createShellState, type ShellState } from '../features/application/fe/machine.ts';
export type { ShellShape } from '../features/application/fe/shell-scope.ts';
export { withHostLast } from '../features/application/fe/surfaces.ts';
export { surfaceNavigationItems, type SurfaceNavigationItem } from './surface-navigation.ts';
export { notifySurfaceActor, sendToSurfaceActor, type SurfaceEventTarget } from './surface-delivery.ts';
export { computeCrumbs, type BreadcrumbItem, type TrailSurfaceState, type UpdateData } from '../features/application/fe/trail.ts';
export {
  computeTrail,
  topLevelState,
  type ComputedTrail,
  type SurfaceChrome,
  type SurfaceStateChrome,
  type SurfaceStateValue,
} from '../features/application/fe/chrome.ts';
export type { ShellNotify, ShellOptions, ShellParams, ShellStorage } from '../features/application/fe/types.ts';

// What the palette lists and searches, and what needs the person (`features/application/fe/{palette,attention.ts}`)
export { isWaiting, type WindowAttention } from '../features/application/fe/attention.ts';
export { type WindowCommand } from '../features/application/fe/palette/commands.ts';
export {
  COMMANDS,
  paletteGroups,
  searched,
  type PaletteChoice,
  type PaletteGroup,
  type PaletteRow,
} from '../features/application/fe/palette/groups.ts';
export { createSearch, type AskSource, type SearchSource, type SourceAnswer } from '../features/application/fe/palette/search.ts';
export { keepSelection, moveSelection, selectRow, selectTop } from '../features/application/fe/palette/selection.ts';
export { PALETTE_COMMAND } from '../features/application/fe/palette/handlers.ts';
export { weightOf, type Uses } from '../features/application/uses.ts';

// The Packs surface, the pack-frontend loader the shell is given, and the install a deep link asks for
// (`features/packs/fe/`)
export {
  default as packsMachine,
  packsChrome,
  type PacksContext,
  type PacksState,
  type InstalledPackSummary,
  type AppPackSourceSummary,
} from '../features/packs/fe/machine.ts';
export {
  createPackFrontends,
  loadPackFEEntry,
  type DevPackFrontends,
  type PackFrontendIO,
  type PackFrontendStyles,
  type PackFrontendStyle,
} from '../features/packs/fe/frontends.ts';
export { installFromProtocol, readInstallLink, type InstallLink, type PackInstallRequest } from '../features/packs/fe/install-url.ts';

// The Settings view's machine, as the renderer pairs it with the view's components (`features/settings/fe/`)
export {
  default as settingsMachine,
  settingsChrome,
  type SettingsContext,
  type SettingsEvents,
  type SettingsState,
} from '../features/settings/fe/machine.ts';
export type { DataEnd, DataWork, SettingsFeature } from '../features/settings/asks.ts';

// The Developer page: what it asks and follows, and what it makes of rows, code and log lines (`features/developer/`)
export type { DeveloperFeature } from '../features/developer/asks.ts';
export {
  cellOf,
  shapeOf,
  type Cell,
  type CodeAnswer,
  type CodeRequest,
  type DataCatalog,
  type DataRow,
  type DataRows,
  type ResultShape,
  type RowsRequest,
  type SavedQuery,
  type Stage,
} from '../features/developer/data.ts';
export { codeFor, examplesOf, firstCode, type CatalogItem, type CodeExample } from '../features/developer/starters.ts';
export { filterMatches, parseFilter, type TextFilter } from '../features/developer/filter.ts';
export { LOG_FIELDS, LOG_LEVELS, type LogLine, type LogName, type LogPage, type LogRequest } from '../features/developer/logs.ts';

export type HostSurfaces = {
  application: ShellState;
  packs: typeof packsMachineRef;
  settings: typeof settingsMachineRef;
};

const hostBinding = /*#__PURE__*/ vueBinding<HostSurfaces>((name) => resolveName(name, HOST_PACK_ID));

export const provideHostState = hostBinding.provide;

/** Vue binding for host surfaces and their started children. */
export const useHostState = hostBinding.useState;

export type { FollowView } from './followed.ts';
export { createWindowSettings, type AskSettings, type WindowSettings } from './window-settings.ts';
export { settingsProblems, isEqual } from '../features/settings/document.ts';
export { settingsDefinition } from '../features/settings/target.ts';

export type { PacksAsks } from '../features/packs/asks.ts';
export type { SecretsAsks } from '../features/secrets/asks.ts';
export { createWindowPackCatalog } from './pack-catalog.ts';
export type { PackCatalogSnapshot } from '../packs/catalog-types.ts';

export type { FrontendAdmission } from './frontend-admission.ts';
