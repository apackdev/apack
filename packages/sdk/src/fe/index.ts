// Types describing what a pack contributes — pack-facing, unlike the
// registration functions in ./host.

// The preload bridge: its declaration, and the `window.electronAPI` global that is a view of it. Naming
// the types is also what keeps this module in the emitted declarations — without a re-export of some kind,
// every pack importing `@apackdev/sdk/fe` loses the global with nothing to say so.
export type { _ApiStatusEvent, _AppUpdate, _AttentionNotice, _BackendPortTransport, _HostBridge } from './electron-api.ts';
// What the bridge's `browser` says of the in-app browser's pages, for the feature that has them
export type { BrowserDownload, BrowserKey, BrowserPage, BrowserPageAction, BrowserPagePlace, BrowserPageTab } from './browser-pages.ts';
// The event type that global's `speech.onEvent` hands back, by name because the main process sends it
export type { SpeechEvent } from './speech-event.ts';
export type { Surface, SurfaceDefinition, SurfaceLifecycleEvent, RouteComponents } from './surface.ts';
export type {
  BreadcrumbItem,
  BreadcrumbSpec,
  ComputedTrail,
  MenuSpec,
  SurfaceChrome,
  SurfaceStateChrome,
  SurfaceStateValue,
} from './chrome.ts';
export { isState } from '../state-guard.ts';
export type { PackFEFeature, PackFERegistration } from './pack-fe-registration.ts';
export { useFeature, type FeatureClient } from './feature.ts';
export { packWindow } from './pack-window.ts';
export { usePageCommands, usePlace, type Place } from './place.ts';
export { _OWNER, useDraft, type Draft, type Edits } from './draft.ts';
export { pageSurface, type PageSurfaceOptions } from './page-surface.ts';
export { frontendRegistrationOf, type PackFrontend } from './pack-frontend.ts';
export { surfaceStorage, type SurfaceStorage } from './surface-storage.ts';
export { surfaceDrafts, useSurfaceDraft, type SurfaceDrafts } from './surface-draft.ts';
export { useSurfaceMemory } from './surface-memory.ts';
export { pasteIntoElement } from './input-paste.ts';
export { untypedUseView, type UseViewOptions, type ViewState } from './views.ts';
export { freshKey } from './fresh-key.ts';
export type { ViewRequest, ViewUpdate } from '../framework/views.ts';
export { _useSurfaceData } from './surface-data.ts';
export { isChatShut, useShell, type Shell, type HostShellEvent, type HostShellState, type ShellPanelSizes } from './shell.ts';
export { ask, confirm, notify, type Confirmation, type Notice, type Question, type ShellPrompts } from './prompts.ts';
export {
  _setNoticesCorner,
  focusUnlessCovered,
  isAnyMenuOpen,
  noticesCorner,
  useTrackedMenuOpen,
  type NoticesCorner,
} from './menu-state.ts';
export {
  EXTRA_BLOCK_ITEMS_KEY,
  textEditorExtensionsRegistry,
  type BlockItem,
  type TextEditorExtensions,
  type TextEditorExtensionsBinding,
} from './text-editor-extensions.ts';

export type { ContextMenuItem } from './context-menu.ts';
export { createNavHistory, pushNavHistory, goBack, goForward, canGoBack, canGoForward, type NavHistory } from './nav-history.ts';
export { getNextAvailableColor, ALL_COLORS, type TabGroupColor } from './tab-groups.ts';
export type { TrailClickEvent } from './route-trailer.ts';
export { getDesignated, hasDesignation } from '../designations/index.ts';

export { hostClock, onHostDispose, type FeClock } from './clock.ts';
export { sessionNumber, terminalViews, type TerminalViewStream } from './terminal-views.ts';
export { useSavedSetting, useSettingsDraft } from './settings-draft.ts';
export {
  untypedUseSettings,
  useSettingsSave,
  useSettingsStatus,
  useAppSettings,
  type FeSettingsHandle,
  type ReadonlyFeSettingsHandle,
  type SettingsPort,
  type SettingsSaveStatus,
  type SettingsTarget,
  type SettingUpdate,
} from './settings.ts';

export {
  untypedOpenSurface,
  openEntity,
  entityIs,
  entityTypeOf,
  openLink,
  openHelp,
  openSettings,
  type AppSettingsPage,
  type SettingsPageTarget,
  type SurfaceEvent,
} from './navigation.ts';

export { stepIcon } from './step-icon.ts';
export {
  getArtifactBinding,
  getBlockBinding,
  useArtifactDeclarations,
  useBlockDeclarations,
  useDslDeclarations,
  type DslDeclaration,
  type FrontendBinding,
} from './pack-parts.ts';

// What a reference in a text looks like, and what it leads to
export {
  getReferenceTypeDeclaration,
  getReferenceCategoryDeclarations,
  getReferenceTypeBinding,
  getReferenceCategoryBinding,
  onReferenceBindingsChanged,
  onReferenceDeclarationsChanged,
  formatReferenceHref,
  parseReferenceHref,
  type ReferenceTarget,
  type ReferenceTypeConfig,
  type ReferenceItem,
  type ReferenceBindings,
} from './reference-types.ts';
