import type { Read } from '@apackdev/state';
import {
  canGoBack,
  canGoForward,
  createNavHistory,
  getNextAvailableColor,
  goBack,
  goForward,
  loadTabGroups,
  processHotkeys,
  pushNavHistory,
  saveTabGroups,
  surfaceStorage,
  type HotkeyEvent,
  type HotkeysMap,
  type TabGroup,
  type TabGroupColor,
} from '@apackdev/sdk/fe';
import type { KeyboardShortcut } from '@apackdev/sdk/types';
import { ref as featureRef } from '#generated/ref.ts';
import { state } from '#generated/state.ts';
import type { CodeSettings } from '../be/types.ts';
import type { OutgoingCodeEvents } from '#features/code/be/contract.ts';
import type { ActionTab, CodeContext, OpenFile, PromptTab, TerminalTab } from './contract.ts';
import type { CodeInboxEvent, PanelType } from './inbox.ts';
import { terminalNameFor } from '#features/terminal/terminal-name.ts';
export type { OpenFile, TerminalTab, QuickOpenResult, CodeContext } from './contract.ts';
export type { PanelType } from './inbox.ts';
export type { TabGroupColor, TabGroup };

import { saveOpenTabs, loadPersistedTabs, sortTabsByPinned } from './utils/persisted-tabs.ts';
import { loadRecentFiles, addRecentFile } from './utils/recent-files.ts';
import { pushTabViewHistory, nextActiveFromHistory, removeTabs, reorderTabs } from './utils/tab-management.ts';
import { diffTab, diffTabPath, refreshedDiffTab } from './utils/diff-tabs.ts';
import { isAtOrUnder, movedPath } from './utils/file-paths.ts';
import { terminalPool, viewSettingsOf } from './utils/terminal-pool.ts';

// Child state machines
import { explorerState, type CodeExplorerReport } from './features/explorer/state.ts';
import { searchState } from './features/search/state.ts';
import { commitState, type CommitReport, type OpenDiffRef } from './features/commit/state.ts';
import { pullRequestState, type CodePullRequestReport } from './features/pull-request/state.ts';
import { terminalState, type CodeTerminalEvent, type CodeTerminalReport, type TerminalInfo } from './features/terminal/state.ts';
import { actionsState, type CodeActionsReport } from './features/actions/state.ts';
import { promptsState, type CodePromptsReport } from './features/prompts/state.ts';
import { githubState } from './features/github/state.ts';

/** This surface's window storage: the prefix is its ref, so these names are scoped to it. */
const storage = surfaceStorage(featureRef('code'));

export const id = 'code' as const;

// Module-level callback for getting editor selection text.
// Set by canvas.vue so the state machine can read Monaco selection without Vue refs.
let _editorSelectionGetter: (() => string) | null = null;
export function setEditorSelectionGetter(getter: (() => string) | null) {
  _editorSelectionGetter = getter;
}

const ALL_PANELS: PanelType[] = ['explorer', 'search', 'commit', 'pr', 'actions', 'prompts'];

type CodeTab = OpenFile | TerminalTab | ActionTab | PromptTab;

/** IDs of terminals currently open as canvas tabs */
function getTabbedTerminalIds(openFiles: readonly Read<CodeTab>[]): Set<string> {
  return new Set(openFiles.flatMap((f) => ('isTerminal' in f ? [f.terminalInfo.id] : [])));
}

/**
 * Whether a diff is edited in place: its right side is the file in the working tree, as text. A pull request's is a
 * commit's, a staged one's is the index's, and an image, another binary file or one that is not UTF-8 has no text to edit
 */
export function isEditableDiff({ isDiff, isPrDiff, gitFile, gitDiff, isOtherEncoding, originalContent }: Read<OpenFile>): boolean {
  if (!isDiff || isPrDiff || gitFile?.staged !== false) return false;
  return !gitDiff?.isImage && !isOtherEncoding && !originalContent?.includes('\0');
}

/**
 * Whether a tab holds its file's text, which is what a save writes over the file. Of an image, a video, another binary
 * file, one that is not UTF-8, a deleted one or a terminal it holds what stands for that
 */
function holdsFileText(tab: Read<CodeTab>): boolean {
  const { isImage, isVideo, isBinary, isOtherEncoding, deletedFilePath } = tab as Read<OpenFile>;
  return !('isTerminal' in tab) && !isImage && !isVideo && !isBinary && !isOtherEncoding && deletedFilePath === undefined;
}

/** What a tab is called where it is spoken of: its file's name, its action's or prompt's label, or the terminal's title */
export function tabName(tab: Read<CodeTab>): string {
  if ('isTerminal' in tab) return tab.terminalInfo.customTitle || tab.terminalInfo.title;
  if ('isAction' in tab) return tab.actionEntity.label;
  if ('isPrompt' in tab) return tab.promptEntity.label;
  const path = tab.gitFile?.path ?? tab.path;
  return path.split('/').pop() || path;
}

/** The tabs a close would close, whether of one tab or of a group's */
const tabsOf = (openFiles: readonly Read<CodeTab>[], closing: ClosedBy): Read<CodeTab>[] =>
  openFiles.filter((tab) => ('path' in closing ? tab.path === closing.path : tab.groupId === closing.groupId));

type ClosedBy = Read<NonNullable<CodeContext['pendingEditedClose']>['closing']>;

/** What is asked before a close that would drop text nobody saved; nothing when it would drop none */
function editedCloseOf(openFiles: readonly Read<CodeTab>[], closing: ClosedBy): CodeContext['pendingEditedClose'] {
  const edited = tabsOf(openFiles, closing)
    .filter((tab) => tab.modified)
    .map((tab) => tab.path);
  return edited.length > 0 ? { closing, edited, saving: [] } : null;
}

/** The close a question about unsaved text was asked for, to make again once it is answered */
const closeAgain = (closing: ClosedBy, discardEdits: boolean): CodeEvent =>
  'path' in closing
    ? { type: 'CLOSE_TAB', path: closing.path, discardEdits }
    : { type: 'DELETE_GROUP', groupId: closing.groupId, closeTabsInGroup: true, discardEdits };

/** The question about unsaved text, while anything it is about is still open */
const editedCloseOver = (data: Read<CodeContext>, openFiles: readonly Read<CodeTab>[]) =>
  data.pendingEditedClose && tabsOf(openFiles, data.pendingEditedClose.closing).length > 0 ? data.pendingEditedClose : null;

/** A file's tab once `content` was written: edited still where it holds more than that */
const savedFileTab = <T extends OpenFile>(tab: T, content: string): T => ({
  ...tab,
  originalContent: content,
  modified: tab.content !== content,
  pendingSaveConflict: false,
  externallyModified: false,
  externalModificationTime: undefined,
});

function openDiffRefsOf(openFiles: readonly Read<CodeTab>[]): OpenDiffRef[] {
  return openFiles
    .filter((f): f is Read<OpenFile> => Boolean(f.isDiff && 'gitFile' in f && f.gitFile && !('isPrDiff' in f && f.isPrDiff)))
    .map((f) => ({ tab: f.path, path: f.gitFile!.path, staged: f.gitFile!.staged }));
}

function createTerminalTab(info: Read<TerminalInfo>): TerminalTab {
  return {
    path: `terminal:${info.id}`,
    content: '',
    originalContent: '',
    modified: false,
    isTerminal: true,
    terminalInfo: info as TerminalInfo,
  };
}

// Insert a newly-restored tab into its persisted slot. Non-persisted tabs go to the end.
function insertByPersistedOrder<T extends { path: string }>(
  openFiles: T[],
  newTab: T,
  pendingOrder: ReadonlyArray<{ path: string; order: number }>,
): T[] {
  const orderMap = new Map(pendingOrder.map((t) => [t.path, t.order]));
  const newOrder = orderMap.get(newTab.path);

  if (newOrder === undefined) {
    return [...openFiles, newTab];
  }

  const insertAt = openFiles.findIndex((f) => {
    const o = orderMap.get(f.path);
    return o !== undefined && o > newOrder;
  });

  if (insertAt === -1) {
    return [...openFiles, newTab];
  }

  return [...openFiles.slice(0, insertAt), newTab, ...openFiles.slice(insertAt)];
}

function deleteEmptyGroups(openFiles: readonly Read<CodeTab>[], tabGroups: readonly Read<TabGroup>[], targetGroupId?: string): TabGroup[] {
  if (!targetGroupId) return tabGroups as TabGroup[];
  const remaining = openFiles.filter((f) => 'groupId' in f && f.groupId === targetGroupId);
  if (remaining.length === 0) {
    return (tabGroups as TabGroup[]).filter((g) => g.id !== targetGroupId);
  }
  return tabGroups as TabGroup[];
}

function groupIdsForOpenTabs(openFiles: readonly Read<CodeTab>[]): Set<string> {
  return new Set(
    openFiles
      .map((file) => ('groupId' in file ? file.groupId : undefined))
      .filter((groupId): groupId is string => typeof groupId === 'string' && groupId.length > 0),
  );
}

/**
 * The groups still named by a tab: one that is open, **or one a restore is still expecting**.
 */
function pruneEmptyTabGroups(
  openFiles: readonly Read<CodeTab>[],
  tabGroups: readonly Read<TabGroup>[],
  stillExpected: Read<CodeContext['pendingPersistedMetadata']>,
): TabGroup[] {
  const groupIds = groupIdsForOpenTabs(openFiles);
  for (const metadata of Object.values(stillExpected ?? {})) {
    if (metadata.groupId) groupIds.add(metadata.groupId);
  }
  return (tabGroups as TabGroup[]).filter((group) => groupIds.has(group.id));
}

function prunePersistedTabGroups(groups: TabGroup[], tabs: Array<{ groupId?: string }>): TabGroup[] {
  const groupIds = new Set(
    tabs.map((tab) => tab.groupId).filter((groupId): groupId is string => typeof groupId === 'string' && groupId.length > 0),
  );
  return groups.filter((group) => groupIds.has(group.id));
}

function unarrivedPaths(data: Read<CodeContext>): ReadonlySet<string> {
  const expected = data.pendingPersistedMetadata;
  const expectedKeys = expected ? Object.keys(expected) : [];
  if (expectedKeys.length === 0) return new Set();
  const open = new Set(data.openFiles.map((file) => file.path));
  return new Set(expectedKeys.filter((path) => !open.has(path)));
}

/**
 * Writes this window's tab layout, **if this window is the one that keeps it** (M5).
 */
function persistCodeTabs(data: Read<CodeContext>): void {
  if (!data.ownsAppLayout) return;
  const stillExpected = unarrivedPaths(data);
  const tabGroups = pruneEmptyTabGroups(data.openFiles, data.tabGroups, data.pendingPersistedMetadata);
  saveOpenTabs(data.openFiles as CodeTab[], data.activeFilePath, data.panelTerminalId, data.panelTerminalExpanded, stillExpected);
  saveTabGroups(storage, 'tab-groups', tabGroups);
}

function saveTabs(data: Read<CodeContext>, force = false): void {
  if (!data.tabsRestored) return;
  if (!force && data.pendingTabOrder !== undefined) return;
  persistCodeTabs(data);
}

function finalizeRestoreState(data: Read<CodeContext>): Partial<CodeContext> {
  if (data.pendingTabOrder === undefined && data.pendingPersistedMetadata === undefined && data.pendingTerminalTabIds === undefined) {
    return {};
  }

  const openPaths = new Set(data.openFiles.map((file) => file.path));
  const stillExpectedEntries = Object.entries(data.pendingPersistedMetadata ?? {}).filter(([path]) => !openPaths.has(path));
  const stillExpected: Record<string, { groupId?: string; isPinned?: boolean; isPreview?: boolean }> | undefined =
    stillExpectedEntries.length > 0 ? Object.fromEntries(stillExpectedEntries.map(([path, meta]) => [path, { ...meta }])) : undefined;
  const activeFilePath =
    data.activeFilePath && openPaths.has(data.activeFilePath) ? data.activeFilePath : (data.openFiles[0]?.path ?? null);

  return {
    pendingTabOrder: undefined,
    pendingPersistedMetadata: stillExpected,
    pendingTerminalTabIds: undefined,
    tabGroups: pruneEmptyTabGroups(data.openFiles, data.tabGroups, stillExpected),
    activeFilePath,
  };
}

function addTabPatch(
  data: Read<CodeContext>,
  tab: CodeTab,
  replacePreview?: boolean,
  extraUpdates?: Partial<CodeContext>,
): Partial<CodeContext> {
  const enablePreview = data.settings?.enablePreview ?? true;
  let openFiles = [...(data.openFiles as CodeTab[])];

  const persistedMetadata = data.pendingPersistedMetadata?.[tab.path];
  const incomingTab = persistedMetadata
    ? {
        ...tab,
        groupId: persistedMetadata.groupId,
        isPinned: persistedMetadata.isPinned,
        isPreview: persistedMetadata.isPreview,
      }
    : tab;
  const isRestoring = persistedMetadata !== undefined;

  const existingIndex = openFiles.findIndex((f) => f.path === incomingTab.path);

  if (existingIndex >= 0) {
    openFiles[existingIndex] = { ...openFiles[existingIndex], ...incomingTab };
  } else {
    const isSpecialTab = 'isTerminal' in incomingTab || 'isAction' in incomingTab || 'isPrompt' in incomingTab;
    const shouldPreview = !isRestoring && enablePreview && !isSpecialTab && !replacePreview;

    if (shouldPreview || replacePreview) {
      openFiles = openFiles.filter((f) => !f.isPreview);
    }

    const newTab = shouldPreview ? { ...incomingTab, isPreview: true } : incomingTab;
    openFiles = data.pendingTabOrder
      ? insertByPersistedOrder(openFiles, newTab, data.pendingTabOrder)
      : sortTabsByPinned([...openFiles, newTab]);
  }

  let pendingPersistedMetadata: Record<string, { groupId?: string; isPinned?: boolean; isPreview?: boolean }> | undefined =
    data.pendingPersistedMetadata
      ? Object.fromEntries(Object.entries(data.pendingPersistedMetadata).map(([p, meta]) => [p, { ...meta }]))
      : undefined;
  if (persistedMetadata && pendingPersistedMetadata) {
    delete pendingPersistedMetadata[incomingTab.path];
    if (Object.keys(pendingPersistedMetadata).length === 0) pendingPersistedMetadata = undefined;
  }

  let pendingTabOrder = data.pendingTabOrder ? [...data.pendingTabOrder] : undefined;
  if (pendingTabOrder) {
    const openPaths = new Set(openFiles.map((f) => f.path));
    if (pendingTabOrder.every((t) => openPaths.has(t.path))) {
      pendingTabOrder = undefined;
    }
  }

  let activeFilePath = isRestoring
    ? data.activeFilePath
    : extraUpdates && 'activeFilePath' in extraUpdates
      ? extraUpdates.activeFilePath!
      : incomingTab.path;

  const justFinishedRestore = pendingTabOrder === undefined && data.pendingTabOrder !== undefined;
  if (justFinishedRestore && openFiles.length > 0 && !openFiles.some((f) => f.path === activeFilePath)) {
    activeFilePath = openFiles[0].path;
  }

  const tabGroups =
    pendingTabOrder === undefined
      ? pruneEmptyTabGroups(openFiles, data.tabGroups, pendingPersistedMetadata)
      : (data.tabGroups as TabGroup[]);

  return {
    ...extraUpdates,
    openFiles,
    activeFilePath,
    pendingPersistedMetadata,
    pendingTabOrder,
    tabGroups,
    tabViewHistory: activeFilePath
      ? pushTabViewHistory(data.tabViewHistory as string[], activeFilePath)
      : (data.tabViewHistory as string[]),
  };
}

function removeTabPatch(data: Read<CodeContext>, path: string): Partial<CodeContext> {
  const file = data.openFiles.find((f) => f.path === path);
  const newOpenFiles = (data.openFiles as CodeTab[]).filter((f) => f.path !== path);
  const newActiveFilePath =
    data.activeFilePath === path ? nextActiveFromHistory(data.tabViewHistory as string[], newOpenFiles) : data.activeFilePath;

  const groupId = file?.groupId;
  let newTabGroups = data.tabGroups as TabGroup[];
  if (groupId) {
    const remaining = newOpenFiles.filter((f) => f.groupId === groupId);
    if (remaining.length === 0) newTabGroups = newTabGroups.filter((g) => g.id !== groupId);
  }

  const pendingTabOrder = data.pendingTabOrder?.filter((tab) => tab.path !== path);
  let pendingPersistedMetadata: Record<string, { groupId?: string; isPinned?: boolean; isPreview?: boolean }> | undefined =
    data.pendingPersistedMetadata
      ? Object.fromEntries(Object.entries(data.pendingPersistedMetadata).map(([p, meta]) => [p, { ...meta }]))
      : undefined;
  if (pendingPersistedMetadata && path in pendingPersistedMetadata) {
    delete pendingPersistedMetadata[path];
    if (Object.keys(pendingPersistedMetadata).length === 0) pendingPersistedMetadata = undefined;
  }

  const openPaths = new Set(newOpenFiles.map((f) => f.path));
  const tabViewHistory = (data.tabViewHistory as string[]).filter((p) => openPaths.has(p));

  return {
    openFiles: newOpenFiles,
    activeFilePath: newActiveFilePath,
    tabGroups: newTabGroups,
    tabViewHistory,
    pendingTabOrder: pendingTabOrder && pendingTabOrder.length > 0 ? pendingTabOrder : undefined,
    pendingPersistedMetadata,
  };
}

function extractHotkeys(settings: CodeSettings | undefined, fallback: Read<HotkeysMap>): HotkeysMap {
  const hotkeys: HotkeysMap = {};
  if (settings?.hotkeys) {
    for (const [key, value] of Object.entries(settings.hotkeys)) {
      if (value) hotkeys[key] = value as KeyboardShortcut;
    }
  }
  return Object.keys(hotkeys).length > 0 ? hotkeys : ({ ...fallback } as HotkeysMap);
}

type CodeChildReports =
  | (CodeActionsReport & { from?: string })
  | (CodePromptsReport & { from?: string })
  | (CodeExplorerReport & { from?: string })
  | (CodeTerminalReport & { from?: string })
  | (CommitReport & { from?: string })
  | (CodePullRequestReport & { from?: string });

export type CodeEvent =
  | OutgoingCodeEvents
  | CodeInboxEvent
  | CodeChildReports
  | Extract<
      CodeTerminalEvent,
      { type: 'terminal.CLOSE' | 'terminal.RESTART' | 'terminal.INPUT' | 'terminal.RESIZE' | 'terminal.REFRESH_LIST' }
    >
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: CodeSettings }
  | { type: 'ADD_TAB'; tab: CodeTab; replacePreview?: boolean; extraUpdates?: Partial<CodeContext> }
  | { type: 'SURFACE_ACTIVATED' }
  | { type: 'SURFACE_DEACTIVATED' }
  | { type: 'SURFACE_STARTED'; ownsAppLayout?: boolean }
  | { type: 'REVEAL_LINE'; filePath: string; line: number; column: number; lineText?: string }
  | { type: 'CLEAR_REVEAL_LINE' }
  | { type: 'SELECT_TAB'; path: string }
  | { type: 'UPDATE_TAB_CONTENT'; path: string; content: string }
  | { type: 'REORDER_TABS'; fromIndex: number; toIndex: number }
  // Tab pinning events
  | { type: 'PIN_TAB'; path: string }
  | { type: 'UNPIN_TAB'; path: string }
  | { type: 'PIN_TAB_AT'; path: string; targetPath: string; side: 'left' | 'right' }
  | { type: 'UNPIN_TAB_AT'; path: string; targetPath: string; side: 'left' | 'right' }
  // Tab group events
  | { type: 'CREATE_GROUP'; name: string; tabPaths?: string[] }
  | { type: 'RENAME_GROUP'; groupId: string; name: string }
  | { type: 'CHANGE_GROUP_COLOR'; groupId: string; color: TabGroupColor }
  | { type: 'DELETE_GROUP'; groupId: string; closeTabsInGroup?: boolean; discardEdits?: boolean }
  | { type: 'TOGGLE_GROUP_COLLAPSE'; groupId: string }
  | { type: 'ADD_TAB_TO_GROUP'; path: string; groupId: string }
  | { type: 'ADD_TAB_TO_GROUP_AT'; path: string; groupId: string; targetPath: string; side: 'left' | 'right' }
  | { type: 'REMOVE_TAB_FROM_GROUP'; path: string }
  | { type: 'REORDER_GROUPS'; fromIndex: number; toIndex: number }
  | { type: 'PIN_GROUP'; groupId: string }
  | { type: 'UNPIN_GROUP'; groupId: string }
  // Hotkey events
  | HotkeyEvent
  | { type: 'OPEN_TERMINAL' }
  | { type: 'OPEN_TERMINAL_TAB' }
  | { type: 'NAVIGATE_PREV_PANEL' }
  | { type: 'NAVIGATE_NEXT_PANEL' }
  | { type: 'FOCUS_SEARCH'; selectedText?: string }
  // Quick open events
  | { type: 'TOGGLE_QUICK_OPEN' }
  | { type: 'SHOW_QUICK_OPEN' }
  | { type: 'HIDE_QUICK_OPEN' }
  | { type: 'UPDATE_QUICK_OPEN_QUERY'; query: string }
  | { type: 'SELECT_QUICK_OPEN_RESULT'; index: number }
  | { type: 'OPEN_QUICK_OPEN_RESULT'; path: string }
  | { type: 'SEARCH_IN_FOLDER'; folder: string }
  | { type: 'SAVE_ACTIVE_FILE' }
  | { type: 'SAVE_TAB'; path: string }
  /** A save of a tab ended, with why where it was not done: a close may be waiting on it */
  | { type: 'TAB_SAVE_ENDED'; path: string; failure?: string }
  /** Takes the version on disk of the active file over what was typed into it */
  | { type: 'LOAD_EXTERNAL_CHANGES' }
  | { type: 'CLOSE_ACTIVE_TAB' }
  /** Asks first where it would drop text nobody saved (`pendingEditedClose`), unless told to drop it */
  | { type: 'CLOSE_TAB'; path: string; discardEdits?: boolean }
  | { type: 'SAVE_CLOSE_EDITED' }
  | { type: 'DISCARD_CLOSE_EDITED' }
  | { type: 'CANCEL_CLOSE_EDITED' }
  | { type: 'CONFIRM_CLOSE_TERMINAL' }
  | { type: 'CANCEL_CLOSE_TERMINAL' }
  | { type: 'KILL_TERMINAL'; path: string }
  | { type: 'PROMOTE_PREVIEW_TAB'; path: string }
  // Panel terminal events
  | { type: 'SELECT_PANEL_TERMINAL'; terminalId: string }
  | { type: 'CLOSE_PANEL_TERMINAL' }
  | { type: 'OPEN_TERMINAL_IN_TAB'; terminalId: string }
  | { type: 'MOVE_TERMINAL_TO_PANEL'; path: string }
  | { type: 'TOGGLE_PANEL_TERMINAL' }
  | { type: 'RESTORE_PERSISTED_TABS_SETTLED' }
  | { type: 'NAVIGATE_BACK' }
  | { type: 'NAVIGATE_FORWARD' };

export type CodeShape = {
  data: CodeContext;
  arms: {
    restorePersistedTabsSettle: 'single';
  };
  calls: {
    codeStart: 'single';
  };
  starts: {
    explorer: typeof explorerState;
    terminal: typeof terminalState;
    search: typeof searchState;
    commit: typeof commitState;
    pr: typeof pullRequestState;
    codeActions: typeof actionsState;
    codePrompts: typeof promptsState;
    github: typeof githubState;
  };
  states: {
    canvas: {};
  };
};

const codeState = state<CodeShape, CodeEvent>()({
  initial: 'canvas',
  data: {
    ownsAppLayout: true,
    baseDirectory: '',
    openFiles: [],
    activeFilePath: null,
    isLoading: false,
    error: null,
    selectedPanel: 'explorer' as PanelType,
    tabsRestored: false,
    pendingTabOrder: undefined,
    pendingPersistedMetadata: undefined,
    tabGroups: [],
    isQuickOpenVisible: false,
    quickOpenQuery: '',
    quickOpenResults: [],
    quickOpenSelectedIndex: 0,
    quickOpenLoading: false,
    recentlyOpenedFiles: [],
    tabViewHistory: [],
    hotkeys: {},
    settings: undefined,
    pendingRevealLine: null,
    searchFocusTrigger: 0,
    panelTerminalId: null,
    panelTerminalExpanded: false,
    pendingTerminalTabIds: undefined,
    pendingTerminalClose: null,
    pendingEditedClose: null,
    panelNavHistory: createNavHistory('explorer' as PanelType),
  },
  starts: () => ({
    explorer: explorerState,
    terminal: terminalState,
    search: searchState,
    commit: commitState,
    pr: pullRequestState,
    codeActions: actionsState,
    codePrompts: promptsState,
    github: githubState,
  }),
  /**
   * Owns the terminal pool lifecycle, window focus external-change checks, and the persisted-tab restore settle timer.
   * Stopping the surface disposes every pooled emulator and removes every listener and timer cleanly.
   */
  setup: ({ arm, tell }) => {
    const checkExternal = () => {
      tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES', by: 'window' });
    };
    const hasWindow = typeof window !== 'undefined';
    if (hasWindow) {
      window.addEventListener('focus', checkExternal);
      arm('restorePersistedTabsSettle');
    }

    return () => {
      if (hasWindow) window.removeEventListener('focus', checkExternal);
      terminalPool.disposeAll();
    };
  },
  arms: ({ single }) => ({
    restorePersistedTabsSettle: single({
      after: 2500,
      expired: ({ raise }) => {
        raise({ type: 'RESTORE_PERSISTED_TABS_SETTLED' });
      },
    }),
  }),
  /** Restores persisted tabs on surface startup */
  run: ({ tell, child }) => {
    const {
      tabs: persistedTabs,
      activeFilePath: persistedActive,
      panelTerminalId: persistedPanelTerminal,
      panelTerminalExpanded: persistedExpanded,
    } = loadPersistedTabs();
    const persistedGroups = prunePersistedTabGroups(loadTabGroups(storage, 'tab-groups'), persistedTabs);

    const tabOrder = persistedTabs.map((tab) => ({ path: tab.path, order: tab.order }));
    const metadataMap: Record<string, { groupId?: string; isPinned?: boolean; isPreview?: boolean }> = {};
    for (const tab of persistedTabs) {
      metadataMap[tab.path] = {
        groupId: tab.groupId,
        isPinned: tab.isPinned,
        isPreview: tab.isPreview,
      };
    }

    const persistedPaths = new Set(persistedTabs.map((t) => t.path));
    const restoredActive = persistedActive && persistedPaths.has(persistedActive) ? persistedActive : (persistedTabs[0]?.path ?? null);

    const terminalTabIds = persistedTabs.filter((t) => t.type === 'terminal').map((t) => t.terminalId!);
    const restoredPanelTerminal = persistedPanelTerminal && terminalTabIds.includes(persistedPanelTerminal) ? null : persistedPanelTerminal;

    if (persistedTabs.length > 0) {
      const fileTabs = persistedTabs.filter((tab) => tab.type === 'file');
      const terminalTabs = persistedTabs.filter((tab) => tab.type === 'terminal');
      const actionTabs = persistedTabs.filter((tab) => tab.type === 'action');
      const promptTabs = persistedTabs.filter((tab) => tab.type === 'prompt');

      console.log('[Code Surface] tabs to restore:', {
        actionCount: actionTabs.length,
        fileCount: fileTabs.length,
        terminalCount: terminalTabs.length,
        promptCount: promptTabs.length,
        totalCount: persistedTabs.length,
      });

      if (fileTabs.length > 0) {
        tell(child('explorer'), { type: 'explorer.OPEN_FILES', paths: fileTabs.map((t) => t.path) });
      }
      if (actionTabs.length > 0) {
        tell(child('codeActions'), { type: 'codeActions.OPEN_TABS', actionIds: actionTabs.map((t) => t.actionId!) });
      }
      if (promptTabs.length > 0) {
        tell(child('codePrompts'), { type: 'codePrompts.OPEN_TABS', promptIds: promptTabs.map((t) => t.promptId!) });
      }
    }

    return {
      data: {
        tabsRestored: true,
        pendingTabOrder: tabOrder.length > 0 ? tabOrder : undefined,
        pendingPersistedMetadata: Object.keys(metadataMap).length > 0 ? metadataMap : undefined,
        tabGroups: persistedGroups,
        activeFilePath: restoredActive,
        panelTerminalId: restoredPanelTerminal,
        panelTerminalExpanded: restoredPanelTerminal ? persistedExpanded : false,
        pendingTerminalTabIds: terminalTabIds.length > 0 ? terminalTabIds : undefined,
      },
    };
  },
  calls: ({ single }) => ({
    codeStart: single('code', 'GET_CODE_START', {
      done: (outcome, { data, tell, child }) => {
        if (!outcome.ok) return;
        const started = outcome.value;
        const baseDirectory = started.baseDirectory || '';
        const hotkeys = extractHotkeys(started.settings, data.hotkeys);

        terminalPool.setCopyOnSelect(started.settings?.copyOnSelect === true);
        terminalPool.setViewSettings(viewSettingsOf(started.settings));

        // Hand the start to every child panel
        tell(child('explorer'), { type: 'CODE_STARTED', data: { baseDirectory: started.baseDirectory ?? null } });
        tell(child('terminal'), { type: 'CODE_STARTED', baseDirectory, settings: started.settings });
        tell(child('search'), { type: 'CODE_STARTED', baseDirectory });
        tell(child('commit'), {
          type: 'CODE_STARTED',
          directory: baseDirectory,
          openedDirectory: started.openedDirectory ?? baseDirectory,
        });
        tell(child('pr'), { type: 'CODE_STARTED', directory: baseDirectory });

        return {
          data: {
            baseDirectory,
            recentlyOpenedFiles: loadRecentFiles(baseDirectory),
            settings: started.settings,
            hotkeys,
          },
        };
      },
    }),
  }),
  on: {
    // ── Lifecycle & settings ───────────────────────────────────────────────────────────
    SURFACE_STARTED: (event, { cancel, call }) => {
      cancel('codeStart');
      call('codeStart');
      return { data: { ownsAppLayout: event.ownsAppLayout !== false } };
    },
    BASE_DIRECTORY_CHANGED: (_event, { cancel, call }) => {
      cancel('codeStart');
      call('codeStart');
    },
    CLI_TEST_RESULT: () => {},
    FEATURE_SETTINGS_UPDATED: ({ settings }, { data, tell, child }) => {
      const hotkeys = extractHotkeys(settings, data.hotkeys);
      terminalPool.setCopyOnSelect(settings?.copyOnSelect === true);
      terminalPool.setViewSettings(viewSettingsOf(settings));
      tell(child('terminal'), { type: 'SYNC_SETTINGS', settings });
      return { data: { settings, hotkeys } };
    },
    SURFACE_ACTIVATED: (_event, { data, tell, child }) => {
      tell(child('terminal'), { type: 'terminal.REFRESH_LIST' });
      tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: data.selectedPanel === 'pr' });
      tell(child('commit'), { type: data.selectedPanel === 'commit' ? 'commit.SHOWN' : 'commit.HIDDEN' });
    },
    SURFACE_DEACTIVATED: (_event, { tell, child }) => {
      tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: false });
      tell(child('commit'), { type: 'commit.HIDDEN' });
    },

    // ── Routed inbox & backend events to children ─────────────────────────────────────
    'terminal.CREATE': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.CLOSE': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.RESTART': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.INPUT': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.RESIZE': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.REFRESH_LIST': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'explorer.SET_BASE_DIRECTORY': (event, { tell, child }) => {
      tell(child('explorer'), event);
    },
    'explorer.OPEN_FILE': (event, { tell, child, raise }) => {
      tell(child('explorer'), event);
      raise({ type: 'SELECT_PANEL', panel: 'explorer' });
    },
    'codeActions.OPEN_ACTION': (event, { tell, child }) => {
      tell(child('codeActions'), event);
    },
    'codePrompts.OPEN_PROMPT': (event, { tell, child }) => {
      tell(child('codePrompts'), event);
    },
    'explorer.FILE_CHANGED_EXTERNALLY': (ev, { data, tell, child }) => {
      const file = data.openFiles.find((f) => f.path === ev.data.path);
      if (!file || file.isDiff || ev.data.changeType === 'unlink') return;

      const updatedFiles = (data.openFiles as CodeTab[]).map((f) => {
        if (f.path === ev.data.path && !f.isDiff) {
          return {
            ...f,
            externallyModified: true,
            externalModificationTime: ev.data.modifiedAt,
            pendingSaveConflict: f.modified,
          };
        }
        return f;
      });

      // Read again whether or not it was edited: what it says decides whether the change is under the edit, since a
      // file's own save is reported as a change too
      tell(child('explorer'), { type: 'explorer.REFRESH_FILE', path: ev.data.path });
      const nextData = { ...data, openFiles: updatedFiles };
      saveTabs(nextData);
      return { data: { openFiles: updatedFiles } };
    },
    // Of the folder this window shows: another folder's is news of one it has left, or has yet to ask about
    'repository.CHANGED': (event, { data, tell, child }) => {
      if (event.directory !== data.baseDirectory) return;
      tell(child('commit'), event);
      // The commits and the branches are all of a repository a pull request is read from
      if (event.changed.history || event.changed.refs) tell(child('pr'), { type: 'repository.CHANGED' });
    },
    'terminal.CREATED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.CLIPBOARD': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.BELL': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.NOTIFIED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.PROGRESS': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.TITLED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.CLOSED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.CRASHED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.RESIZED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.RESTARTED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.RENAMED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.CWD_CHANGED': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.KEPT': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'terminal.STATUS': (event, { tell, child }) => {
      tell(child('terminal'), event);
    },
    'github.ACCOUNT_CHANGED': (event, { tell, child }) => {
      tell(child('github'), event);
    },

    // ── Reports from children ─────────────────────────────────────────────────────────
    CODE_ACTIONS_SHOW_TAB: ({ tab }, { data }) => {
      if (data.openFiles.some((f) => f.path === tab.path)) {
        const next: Partial<CodeContext> = {
          activeFilePath: tab.path,
          tabViewHistory: pushTabViewHistory(data.tabViewHistory as string[], tab.path),
        };
        saveTabs({ ...data, ...next });
        return { data: next };
      }
      const patch = addTabPatch(data, tab, true);
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    CODE_ACTIONS_ACTION_SAVED: ({ action, content }, { data, raise }) => {
      const openFiles = (data.openFiles as CodeTab[]).map((file) =>
        'isAction' in file && file.isAction && file.actionEntity.id === action.id
          ? { ...file, actionEntity: action, modified: file.content !== content }
          : file,
      );
      saveTabs({ ...data, openFiles });
      raise({ type: 'TAB_SAVE_ENDED', path: `action:${action.id}` });
      return { data: { openFiles } };
    },
    CODE_ACTIONS_SAVE_FAILED: ({ actionId, message }, { raise }) => {
      raise({ type: 'TAB_SAVE_ENDED', path: `action:${actionId}`, failure: message });
    },
    CODE_PROMPTS_SHOW_TAB: ({ tab }, { data }) => {
      if (data.openFiles.some((f) => f.path === tab.path)) {
        const next: Partial<CodeContext> = {
          activeFilePath: tab.path,
          tabViewHistory: pushTabViewHistory(data.tabViewHistory as string[], tab.path),
        };
        saveTabs({ ...data, ...next });
        return { data: next };
      }
      const patch = addTabPatch(data, tab, true);
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    CODE_PROMPTS_PROMPT_SAVED: ({ prompt, content }, { data, raise }) => {
      const openFiles = (data.openFiles as CodeTab[]).map((file) =>
        'isPrompt' in file && file.isPrompt && file.promptEntity.id === prompt.id
          ? { ...file, promptEntity: prompt, modified: file.content !== content }
          : file,
      );
      saveTabs({ ...data, openFiles });
      raise({ type: 'TAB_SAVE_ENDED', path: `prompt:${prompt.id}` });
      return { data: { openFiles } };
    },
    CODE_PROMPTS_SAVE_FAILED: ({ promptId, message }, { raise }) => {
      raise({ type: 'TAB_SAVE_ENDED', path: `prompt:${promptId}`, failure: message });
    },
    EXPLORER_LOADING: () => ({ data: { isLoading: true, error: null } }),
    EXPLORER_LISTED: () => ({ data: { isLoading: false, error: null } }),
    EXPLORER_FILE_READ: ({ file, reason, editorMode, superseded }, { data, tell, child, now }) => {
      const existingFile = data.openFiles.find((f) => f.path === file.path) as OpenFile | undefined;
      // A tab closed while its file was read again stays closed, and a file that arrives after one opened later
      // leaves that one the preview tab. The file was watched from when it was read, for a tab it does not have
      const previewIsTaken = superseded && (data.settings?.enablePreview ?? true) && data.openFiles.some((f) => f.isPreview);
      if (!existingFile && (reason === 'refresh' || previewIsTaken)) {
        tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path: file.path });
        return { data: { isLoading: false } };
      }

      const MAX_RICH_TEXT_SIZE = 300 * 1024;
      const ext = file.path.split('.').pop()?.toLowerCase() || '';
      const mdEditorDefault = data.settings?.mdEditorDefault ?? false;
      // What a tab shows follows from what the file was read as, which its name says nothing certain of
      const isImage = file.encoding === 'base64';
      const isVideo = file.isVideo === true;
      const isBinary = file.isBinary === true;
      const isOtherEncoding = file.isOtherEncoding === true;
      const opensAsRichText =
        editorMode !== 'plainText'
        && (editorMode === 'richText' || (mdEditorDefault && ext === 'md'))
        && (file.size ?? 0) < MAX_RICH_TEXT_SIZE;
      // One read again stays in the editor it is in, for as long as there is text to type in
      const isRichText =
        !isImage
        && !isVideo
        && !isBinary
        && !isOtherEncoding
        && (reason === 'refresh' ? existingFile?.isRichText === true : opensAsRichText);
      // Text nobody saved is given up only for a reload, which is the user asking for the disk's version over it
      const keepsText = existingFile?.modified === true && reason !== 'reload';
      const changedUnderEdit = keepsText && reason === 'refresh' && file.content !== existingFile.originalContent;

      const updatedRecentFiles = addRecentFile(data.recentlyOpenedFiles as string[], file.path, data.baseDirectory);
      const tab: OpenFile = keepsText
        ? {
            ...existingFile,
            ...(editorMode && { isRichText }),
            ...(reason === 'refresh' && {
              externallyModified: changedUnderEdit,
              externalModificationTime: changedUnderEdit ? new Date(now) : undefined,
              pendingSaveConflict: changedUnderEdit,
            }),
          }
        : {
            path: file.path,
            content: file.content,
            originalContent: file.content,
            modified: false,
            isRichText,
            ...(existingFile
              ? {
                  externallyModified: false,
                  externalModificationTime: undefined,
                  pendingSaveConflict: false,
                }
              : {}),
            isImage,
            isVideo,
            isBinary,
            isOtherEncoding,
          };

      const comesToFront = reason === 'open' && !superseded;
      const patch = addTabPatch(data, tab, false, {
        isLoading: false,
        ...(reason !== 'refresh' && { recentlyOpenedFiles: updatedRecentFiles }),
        ...(!comesToFront && { activeFilePath: data.activeFilePath ?? file.path }),
      });
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next);
      return { data: patch };
    },
    EXPLORER_FILE_SAVED: ({ tab, content }, { data, raise }) => {
      const openFiles = (data.openFiles as CodeTab[]).map((f) => (f.path === tab ? savedFileTab(f as OpenFile, content) : f));
      saveTabs({ ...data, openFiles });
      raise({ type: 'TAB_SAVE_ENDED', path: tab });
      return { data: { openFiles } };
    },
    EXPLORER_FILE_SAVE_FAILED: ({ tab, message }, { raise }) => {
      raise({ type: 'TAB_SAVE_ENDED', path: tab, failure: message });
    },
    EXPLORER_FILE_DELETED: ({ path }, { data, tell, child }) => {
      const gone = data.openFiles.filter((f) => isAtOrUnder(f.path, path)).map((f) => f.path);
      if (gone.length === 0) return;
      for (const closed of gone) tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path: closed });
      const result = removeTabs(data.openFiles as CodeTab[], gone, data.activeFilePath);
      const openPaths = new Set(result.openFiles.map((f) => f.path));
      const tabViewHistory = (data.tabViewHistory as string[]).filter((p) => openPaths.has(p));
      const tabGroups =
        data.tabsRestored && data.pendingTabOrder === undefined
          ? pruneEmptyTabGroups(result.openFiles, data.tabGroups, data.pendingPersistedMetadata)
          : (data.tabGroups as TabGroup[]);
      const patch: Partial<CodeContext> = {
        ...result,
        tabViewHistory,
        tabGroups,
        pendingEditedClose: editedCloseOver(data, result.openFiles) as CodeContext['pendingEditedClose'],
      };
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next);
      return { data: patch };
    },
    /** A tab follows its file: what is typed into it is saved where the file is, and the file is watched there */
    EXPLORER_FILES_MOVED: ({ moved }, { data, tell, child }) => {
      const places = new Map(data.openFiles.map((f) => [f.path, movedPath(f.path, moved)] as const).filter(([from, to]) => from !== to));
      if (places.size === 0) return;
      for (const [from, to] of places) {
        tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path: from });
        tell(child('explorer'), { type: 'explorer.REFRESH_FILE', path: to });
      }
      const placeOf = (path: string) => places.get(path) ?? path;
      // A tab already at the new place was of a file that is not there: nothing is moved onto one that is
      const arrived = new Set(places.values());
      const openFiles = (data.openFiles as CodeTab[])
        .filter((f) => places.has(f.path) || !arrived.has(f.path))
        .map((f) => (places.has(f.path) ? { ...f, path: placeOf(f.path) } : f));
      const patch: Partial<CodeContext> = {
        openFiles,
        activeFilePath: data.activeFilePath && placeOf(data.activeFilePath),
        tabViewHistory: [...new Set(data.tabViewHistory.map(placeOf))],
        ...(data.pendingRevealLine && {
          pendingRevealLine: { ...data.pendingRevealLine, filePath: placeOf(data.pendingRevealLine.filePath) },
        }),
        pendingEditedClose: null,
      };
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    EXPLORER_ERROR: ({ message, notFoundPath }, { data, tell, child }) => {
      // A file that is gone takes its tab with it, unless the tab holds text that would go too
      if (notFoundPath && data.openFiles.some((f) => f.path === notFoundPath && !f.modified)) {
        const result = removeTabs(data.openFiles as CodeTab[], notFoundPath, data.activeFilePath);
        const openPaths = new Set(result.openFiles.map((f) => f.path));
        const tabViewHistory = (data.tabViewHistory as string[]).filter((p) => openPaths.has(p));
        const tabGroups =
          data.tabsRestored && data.pendingTabOrder === undefined
            ? pruneEmptyTabGroups(result.openFiles, data.tabGroups, data.pendingPersistedMetadata)
            : (data.tabGroups as TabGroup[]);
        const patch: Partial<CodeContext> = { ...result, tabViewHistory, tabGroups, error: null, isLoading: false };
        const next = { ...data, ...patch };
        tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
        saveTabs(next);
        return { data: patch };
      }
      return { data: { error: message, isLoading: false } };
    },
    EXPLORER_BASE_DIRECTORY_SET: ({ path }, { data, tell, child }) => {
      const changed = path && path !== data.baseDirectory;
      if (changed) {
        tell(child('search'), { type: 'search.DIRECTORY_CHANGED', baseDirectory: path });
        tell(child('terminal'), { type: 'SYNC_BASE_DIRECTORY', baseDirectory: path });
      }
      return {
        data: {
          baseDirectory: path,
          ...(changed ? { recentlyOpenedFiles: loadRecentFiles(path) } : {}),
        },
      };
    },
    EXPLORER_QUICK_OPEN_RESULTS: ({ results }, { data }) => {
      if (!data.isQuickOpenVisible) return;
      return { data: { quickOpenResults: results, quickOpenLoading: false } };
    },
    EXPLORER_QUICK_OPEN_ERROR: ({ message }, { data }) => {
      if (!data.isQuickOpenVisible) return;
      return { data: { error: message, quickOpenLoading: false } };
    },

    TERMINAL_LIST_LOADED: ({ terminals }, { data }) => {
      const pendingTabIds = data.pendingTerminalTabIds;
      let current: Read<CodeContext> = data;
      let patch: Partial<CodeContext> = {};

      if (pendingTabIds && pendingTabIds.length > 0 && terminals.length > 0) {
        const staleTabPaths: string[] = [];
        for (const terminalId of pendingTabIds) {
          const info = terminals.find((t) => t.id === terminalId);
          if (info) {
            const added = addTabPatch(current, createTerminalTab(info), false, {
              activeFilePath: current.activeFilePath,
            });
            patch = { ...patch, ...added };
            current = { ...current, ...added };
          } else {
            staleTabPaths.push(`terminal:${terminalId}`);
          }
        }
        if (staleTabPaths.length > 0 && current.pendingTabOrder) {
          const filtered = current.pendingTabOrder.filter((t) => !staleTabPaths.includes(t.path));
          patch.pendingTabOrder = filtered.length > 0 ? filtered : undefined;
          current = { ...current, pendingTabOrder: patch.pendingTabOrder };
        }
        patch.pendingTerminalTabIds = undefined;
      }

      const tabbedIds = getTabbedTerminalIds(current.openFiles);
      if (pendingTabIds) {
        for (const tid of pendingTabIds) tabbedIds.add(tid);
      }

      const currentPanelId = current.panelTerminalId;
      const panelTerminalExists = currentPanelId && terminals.some((t) => t.id === currentPanelId);
      const panelTerminalIsTabbed = currentPanelId ? tabbedIds.has(currentPanelId) : false;

      if ((!currentPanelId || !panelTerminalExists || panelTerminalIsTabbed) && terminals.length > 0) {
        const available = terminals.find((t) => !tabbedIds.has(t.id));
        if (available) {
          patch.panelTerminalId = available.id;
        } else if (!panelTerminalExists || panelTerminalIsTabbed) {
          patch.panelTerminalId = null;
        }
      }

      if (Object.keys(patch).length === 0) return;
      saveTabs({ ...current, ...patch });
      return { data: patch };
    },
    TERMINAL_CREATED_FOR_WINDOW: ({ terminalInfo, target }, { data }) => {
      if (target === 'tab') {
        const patch = addTabPatch(data, createTerminalTab(terminalInfo));
        saveTabs({ ...data, ...patch });
        return { data: patch };
      }
      const patch: Partial<CodeContext> = {
        panelTerminalId: terminalInfo.id,
        panelTerminalExpanded: true,
      };
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    TERMINAL_CLOSED_REPORT: ({ terminalId, remainingTerminals }, { data }) => {
      const terminalPath = `terminal:${terminalId}`;
      const result = removeTabs(data.openFiles as CodeTab[], terminalPath, data.activeFilePath);
      if (data.activeFilePath === terminalPath && result.openFiles.length > 0) {
        result.activeFilePath = nextActiveFromHistory(data.tabViewHistory as string[], result.openFiles);
      }
      const openPaths = new Set(result.openFiles.map((f) => f.path));
      const tabViewHistory = (data.tabViewHistory as string[]).filter((p) => openPaths.has(p));
      const tabGroups =
        data.tabsRestored && data.pendingTabOrder === undefined
          ? pruneEmptyTabGroups(result.openFiles, data.tabGroups, data.pendingPersistedMetadata)
          : (data.tabGroups as TabGroup[]);

      let panelUpdate: Partial<CodeContext> = {};
      if (data.panelTerminalId === terminalId) {
        const tabbedIds = getTabbedTerminalIds(result.openFiles);
        const next = remainingTerminals.find((t) => t.id !== terminalId && !tabbedIds.has(t.id));
        panelUpdate = { panelTerminalId: next?.id ?? null };
      }

      const patch: Partial<CodeContext> = {
        ...result,
        tabViewHistory,
        tabGroups,
        ...panelUpdate,
        ...(data.pendingTerminalClose?.path === terminalPath ? { pendingTerminalClose: null } : {}),
      };
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    TERMINAL_TAB_INFO_CHANGED: ({ terminalId, changes }, { data }) => {
      const terminalPath = `terminal:${terminalId}`;
      let changed = false;
      const openFiles = (data.openFiles as CodeTab[]).map((file) => {
        if (file.path === terminalPath && 'isTerminal' in file) {
          changed = true;
          return { ...file, terminalInfo: { ...file.terminalInfo, ...changes } };
        }
        return file;
      });
      if (!changed) return;
      saveTabs({ ...data, openFiles });
      return { data: { openFiles } };
    },
    TERMINAL_OPEN_TAB_REQUEST: ({ terminalInfo, preserveActive }, { data }) => {
      const terminalPath = `terminal:${terminalInfo.id}`;
      const exists = data.openFiles.some((f) => f.path === terminalPath);
      if (exists) {
        if (preserveActive) return;
        const next: Partial<CodeContext> = {
          activeFilePath: terminalPath,
          tabViewHistory: pushTabViewHistory(data.tabViewHistory as string[], terminalPath),
        };
        saveTabs({ ...data, ...next });
        return { data: next };
      }
      const patch = addTabPatch(
        data,
        createTerminalTab(terminalInfo),
        false,
        preserveActive ? { activeFilePath: data.activeFilePath } : undefined,
      );
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },

    OPEN_DIFF_TAB: ({ diff }, { data, tell, child, now }) => {
      const open = data.openFiles.find((file) => file.path === diffTabPath(diff)) as OpenFile | undefined;
      const patch = addTabPatch(data, open ? refreshedDiffTab(open, diff, data.baseDirectory, now) : diffTab(diff, data.baseDirectory));
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next);
      return { data: patch };
    },
    ACTIVATE_DIFF_TAB: ({ tab }, { data }) => {
      const next: Partial<CodeContext> = {
        activeFilePath: tab,
        tabViewHistory: pushTabViewHistory(data.tabViewHistory as string[], tab),
      };
      saveTabs({ ...data, ...next });
      return { data: next };
    },
    REFRESH_DIFF_TAB: ({ diff }, { data, now }) => {
      const tabPath = diffTabPath(diff);
      const openFiles = (data.openFiles as CodeTab[]).map((file) =>
        file.path === tabPath ? refreshedDiffTab(file as OpenFile, diff, data.baseDirectory, now) : file,
      );
      return { data: { openFiles } };
    },
    OPEN_FILE_TAB: ({ file }, { data, tell, child, raise }) => {
      if (file.status === 'deleted') {
        const deletedTab = {
          path: `deleted:${file.path}`,
          content: '',
          originalContent: '',
          modified: false,
          deletedFilePath: file.path,
        };
        const patch = addTabPatch(data, deletedTab);
        saveTabs({ ...data, ...patch });
        return { data: patch };
      }
      tell(child('explorer'), { type: 'explorer.OPEN_FILE', path: file.path, checkoutOf: data.baseDirectory });
      raise({ type: 'SELECT_PANEL', panel: 'explorer' });
    },

    PR_OPEN_DIFF_TAB: ({ tab }, { data }) => {
      const patch = addTabPatch(data, tab);
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    PR_OPEN_FILE: ({ path, checkoutOf }, { tell, child, raise }) => {
      tell(child('explorer'), { type: 'explorer.OPEN_FILE', path, checkoutOf });
      raise({ type: 'SELECT_PANEL', panel: 'explorer' });
    },
    PR_SELECT_PANEL: ({ panel }, { raise }) => {
      raise({ type: 'SELECT_PANEL', panel });
    },

    // ── Surface UI events ─────────────────────────────────────────────────────────────
    ADD_TAB: ({ tab, replacePreview, extraUpdates }, { data, tell, child }) => {
      const patch = addTabPatch(data, tab, replacePreview, extraUpdates);
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next);
      return { data: patch };
    },
    REVEAL_LINE: ({ filePath, line, column, lineText }) => ({
      data: { pendingRevealLine: { filePath, line, column, ...(lineText !== undefined ? { lineText } : {}) } },
    }),
    CLEAR_REVEAL_LINE: () => ({ data: { pendingRevealLine: null } }),
    SELECT_TAB: ({ path }, { data }) => {
      if (path === data.activeFilePath) return;
      const tabViewHistory = pushTabViewHistory(data.tabViewHistory, path);
      const next = { ...data, activeFilePath: path, tabViewHistory };
      saveTabs(next);
      return { data: { activeFilePath: path, tabViewHistory } };
    },
    UPDATE_TAB_CONTENT: ({ path, content }, { data }) => {
      const openFiles = (data.openFiles as CodeTab[]).map((f) => {
        if (f.path !== path) return f;
        if (!('originalContent' in f)) return { ...f, content, modified: true };

        const isModified = content !== f.originalContent;
        return {
          ...f,
          content,
          modified: isModified,
          ...(f.isPreview && isModified ? { isPreview: false } : {}),
        };
      });
      const next = { ...data, openFiles };
      saveTabs(next);
      return { data: { openFiles } };
    },
    REORDER_TABS: ({ fromIndex, toIndex }, { data }) => {
      const openFiles = reorderTabs(data.openFiles as CodeTab[], fromIndex, toIndex);
      const next = { ...data, openFiles };
      saveTabs(next);
      return { data: { openFiles } };
    },

    SELECT_PANEL: ({ panel }, { data, tell, child }) => {
      if (!ALL_PANELS.includes(panel)) {
        tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: false });
        tell(child('commit'), { type: 'commit.HIDDEN' });
        return { data: { selectedPanel: 'explorer' } };
      }
      tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: panel === 'pr' });
      tell(child('commit'), { type: panel === 'commit' ? 'commit.SHOWN' : 'commit.HIDDEN' });
      if (panel === 'commit') tell(child('commit'), { type: 'commit.REFRESH_STATUS' });
      else if (panel === 'pr') tell(child('pr'), { type: 'pr.REFRESH_STATUS' });

      return {
        data: {
          selectedPanel: panel,
          panelNavHistory: pushNavHistory(data.panelNavHistory, panel),
        },
      };
    },
    NAVIGATE_BACK: (_event, { data, tell, child }) => {
      if (!canGoBack(data.panelNavHistory)) return;
      const result = goBack(data.panelNavHistory)!;
      tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: result.entry === 'pr' });
      tell(child('commit'), { type: result.entry === 'commit' ? 'commit.SHOWN' : 'commit.HIDDEN' });
      if (result.entry === 'commit') tell(child('commit'), { type: 'commit.REFRESH_STATUS' });
      else if (result.entry === 'pr') tell(child('pr'), { type: 'pr.REFRESH_STATUS' });
      return { data: { panelNavHistory: result.history, selectedPanel: result.entry } };
    },
    NAVIGATE_FORWARD: (_event, { data, tell, child }) => {
      if (!canGoForward(data.panelNavHistory)) return;
      const result = goForward(data.panelNavHistory)!;
      tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: result.entry === 'pr' });
      tell(child('commit'), { type: result.entry === 'commit' ? 'commit.SHOWN' : 'commit.HIDDEN' });
      if (result.entry === 'commit') tell(child('commit'), { type: 'commit.REFRESH_STATUS' });
      else if (result.entry === 'pr') tell(child('pr'), { type: 'pr.REFRESH_STATUS' });
      return { data: { panelNavHistory: result.history, selectedPanel: result.entry } };
    },

    // ── Tab pinning & groups ──────────────────────────────────────────────────────────
    PROMOTE_PREVIEW_TAB: ({ path }, { data }) => {
      const openFiles = (data.openFiles as CodeTab[]).map((file) => (file.path === path ? { ...file, isPreview: false } : file));
      saveTabs({ ...data, openFiles });
      return { data: { openFiles } };
    },
    PIN_TAB: ({ path }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      const groupId = tab && 'groupId' in tab ? tab.groupId : undefined;
      const updatedFiles = (data.openFiles as CodeTab[]).map((file) =>
        file.path === path ? { ...file, isPinned: true, groupId: undefined, isPreview: false } : file,
      );
      const tabGroups = deleteEmptyGroups(updatedFiles, data.tabGroups, groupId);
      const openFiles = [...updatedFiles.filter((t) => t.isPinned), ...updatedFiles.filter((t) => !t.isPinned)];
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    UNPIN_TAB: ({ path }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      const groupId = tab && 'groupId' in tab ? tab.groupId : undefined;
      const openFiles = (data.openFiles as CodeTab[]).map((file) =>
        file.path === path ? { ...file, isPinned: false, groupId: undefined } : file,
      );
      const tabGroups = deleteEmptyGroups(openFiles, data.tabGroups, groupId);
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    PIN_TAB_AT: ({ path, targetPath, side }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      if (!tab) return;
      const groupId = 'groupId' in tab ? tab.groupId : undefined;
      const remaining = (data.openFiles as CodeTab[]).filter((f) => f.path !== path);
      const movedTab = { ...tab, isPinned: true, groupId: undefined, isPreview: false } as CodeTab;
      const targetIndex = remaining.findIndex((f) => f.path === targetPath);
      const insertAt = targetIndex === -1 ? remaining.filter((t) => t.isPinned).length : side === 'right' ? targetIndex + 1 : targetIndex;
      remaining.splice(insertAt, 0, movedTab);
      const tabGroups = deleteEmptyGroups(remaining, data.tabGroups, groupId);
      saveTabs({ ...data, openFiles: remaining, tabGroups });
      return { data: { openFiles: remaining, tabGroups } };
    },
    UNPIN_TAB_AT: ({ path, targetPath, side }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      if (!tab) return;
      const groupId = 'groupId' in tab ? tab.groupId : undefined;
      const remaining = (data.openFiles as CodeTab[]).filter((f) => f.path !== path);
      const movedTab = { ...tab, isPinned: false, groupId: undefined } as CodeTab;
      const targetIndex = remaining.findIndex((f) => f.path === targetPath);
      const insertAt = targetIndex === -1 ? remaining.length : side === 'right' ? targetIndex + 1 : targetIndex;
      remaining.splice(insertAt, 0, movedTab);
      const tabGroups = deleteEmptyGroups(remaining, data.tabGroups, groupId);
      saveTabs({ ...data, openFiles: remaining, tabGroups });
      return { data: { openFiles: remaining, tabGroups } };
    },
    PIN_GROUP: ({ groupId }, { data }) => {
      const tabGroups = (data.tabGroups as TabGroup[]).map((g) => (g.id === groupId ? { ...g, isPinned: true } : g));
      const updatedFiles = (data.openFiles as CodeTab[]).map((file) =>
        'groupId' in file && file.groupId === groupId ? { ...file, isPinned: true } : file,
      );
      const openFiles = [...updatedFiles.filter((t) => t.isPinned), ...updatedFiles.filter((t) => !t.isPinned)];
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    UNPIN_GROUP: ({ groupId }, { data }) => {
      const tabGroups = (data.tabGroups as TabGroup[]).map((g) => (g.id === groupId ? { ...g, isPinned: false } : g));
      const openFiles = (data.openFiles as CodeTab[]).map((file) =>
        'groupId' in file && file.groupId === groupId ? { ...file, isPinned: false } : file,
      );
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    CREATE_GROUP: ({ name, tabPaths }, { data, now }) => {
      let shouldPinGroup = false;
      if (tabPaths && tabPaths.length > 0) {
        const tabsToAdd = data.openFiles.filter((f) => tabPaths.includes(f.path));
        shouldPinGroup = tabsToAdd.some((tab) => tab.isPinned);
      }
      const color = getNextAvailableColor(data.tabGroups as TabGroup[], shouldPinGroup);
      const newGroup: TabGroup = {
        id: `group-${now}-${Math.random().toString(36).substr(2, 9)}`,
        name,
        color,
        isCollapsed: false,
        isPinned: shouldPinGroup,
        order: data.tabGroups.length,
      };
      const updatedFiles = tabPaths
        ? (data.openFiles as CodeTab[]).map((file) =>
            tabPaths.includes(file.path) ? { ...file, groupId: newGroup.id, isPinned: shouldPinGroup, isPreview: false } : file,
          )
        : (data.openFiles as CodeTab[]);
      const openFiles = [...updatedFiles.filter((t) => t.isPinned), ...updatedFiles.filter((t) => !t.isPinned)];
      const tabGroups = [...(data.tabGroups as TabGroup[]), newGroup];
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    RENAME_GROUP: ({ groupId, name }, { data }) => {
      const tabGroups = (data.tabGroups as TabGroup[]).map((g) => (g.id === groupId ? { ...g, name } : g));
      saveTabs({ ...data, tabGroups });
      return { data: { tabGroups } };
    },
    CHANGE_GROUP_COLOR: ({ groupId, color }, { data }) => {
      const tabGroups = (data.tabGroups as TabGroup[]).map((g) => (g.id === groupId ? { ...g, color } : g));
      saveTabs({ ...data, tabGroups });
      return { data: { tabGroups } };
    },
    DELETE_GROUP: ({ groupId, closeTabsInGroup, discardEdits }, { data, tell, child }) => {
      const asked = closeTabsInGroup && !discardEdits ? editedCloseOf(data.openFiles, { groupId }) : null;
      if (asked) return { data: { pendingEditedClose: asked } };
      const tabGroups = (data.tabGroups as TabGroup[]).filter((g) => g.id !== groupId);
      const openFiles = closeTabsInGroup
        ? (data.openFiles as CodeTab[]).filter((file) => !('groupId' in file) || file.groupId !== groupId)
        : (data.openFiles as CodeTab[]).map((file) =>
            'groupId' in file && file.groupId === groupId ? { ...file, groupId: undefined } : file,
          );
      const openPaths = new Set(openFiles.map((f) => f.path));
      const tabViewHistory = (data.tabViewHistory as string[]).filter((p) => openPaths.has(p));
      const activeWasRemoved = closeTabsInGroup && data.activeFilePath && !openPaths.has(data.activeFilePath);
      const activeFilePath = activeWasRemoved ? nextActiveFromHistory(tabViewHistory, openFiles) : data.activeFilePath;
      const clearPendingClose =
        data.pendingTerminalClose && !openPaths.has(data.pendingTerminalClose.path) ? { pendingTerminalClose: null } : {};
      const pendingEditedClose = editedCloseOver(data, openFiles) as CodeContext['pendingEditedClose'];
      const next = { ...data, tabGroups, openFiles, activeFilePath, tabViewHistory, ...clearPendingClose };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(openFiles) });
      saveTabs(next, true);
      return { data: { tabGroups, openFiles, activeFilePath, tabViewHistory, ...clearPendingClose, pendingEditedClose } };
    },
    TOGGLE_GROUP_COLLAPSE: ({ groupId }, { data }) => {
      const tabGroups = (data.tabGroups as TabGroup[]).map((g) => (g.id === groupId ? { ...g, isCollapsed: !g.isCollapsed } : g));
      saveTabs({ ...data, tabGroups });
      return { data: { tabGroups } };
    },
    ADD_TAB_TO_GROUP: ({ path, groupId }, { data }) => {
      const targetGroup = data.tabGroups.find((g) => g.id === groupId);
      const shouldPin = targetGroup?.isPinned || false;
      const updatedFiles = (data.openFiles as CodeTab[]).map((file) =>
        file.path === path ? { ...file, groupId, isPinned: shouldPin, isPreview: false } : file,
      );
      const openFiles = [...updatedFiles.filter((t) => t.isPinned), ...updatedFiles.filter((t) => !t.isPinned)];
      saveTabs({ ...data, openFiles });
      return { data: { openFiles } };
    },
    ADD_TAB_TO_GROUP_AT: ({ path, groupId, targetPath, side }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      const group = data.tabGroups.find((g) => g.id === groupId);
      if (!tab || !group) return;
      const isPinned = group.isPinned || false;
      const openFiles = (data.openFiles as CodeTab[]).filter((f) => f.path !== path);
      const movedTab = { ...tab, groupId, isPinned, isPreview: false } as CodeTab;
      const targetIndex = openFiles.findIndex((f) => f.path === targetPath);
      // Without the tab it was let go at, it goes to the end of its row
      const endOfRow = isPinned ? openFiles.filter((t) => t.isPinned).length : openFiles.length;
      const insertAt = targetIndex === -1 ? endOfRow : side === 'right' ? targetIndex + 1 : targetIndex;
      openFiles.splice(insertAt, 0, movedTab);
      saveTabs({ ...data, openFiles });
      return { data: { openFiles } };
    },
    REMOVE_TAB_FROM_GROUP: ({ path }, { data }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      const groupId = tab && 'groupId' in tab ? tab.groupId : undefined;
      const openFiles = (data.openFiles as CodeTab[]).map((file) => (file.path === path ? { ...file, groupId: undefined } : file));
      const tabGroups = deleteEmptyGroups(openFiles, data.tabGroups, groupId);
      saveTabs({ ...data, openFiles, tabGroups });
      return { data: { openFiles, tabGroups } };
    },
    REORDER_GROUPS: ({ fromIndex, toIndex }, { data }) => {
      const groups = [...(data.tabGroups as TabGroup[])];
      const [movedGroup] = groups.splice(fromIndex, 1);
      groups.splice(toIndex, 0, movedGroup);
      const tabGroups = groups.map((group, index) => ({ ...group, order: index }));
      saveTabs({ ...data, tabGroups });
      return { data: { tabGroups } };
    },

    // ── Hotkeys & Navigation ──────────────────────────────────────────────────────────
    HOTKEY_PRESSED: (event, { data, raise }) => {
      // Without a tab the key that closes one is left to the window: a popout closes by it
      const hotkeys = data.activeFilePath ? data.hotkeys : { ...data.hotkeys, closeTab: null };
      const actionType = processHotkeys(event, hotkeys as HotkeysMap, {
        openTerminal: 'OPEN_TERMINAL',
        openTerminalTab: 'OPEN_TERMINAL_TAB',
        navigatePrevPanel: 'NAVIGATE_PREV_PANEL',
        navigateNextPanel: 'NAVIGATE_NEXT_PANEL',
        focusSearch: 'FOCUS_SEARCH',
        quickOpen: 'SHOW_QUICK_OPEN',
        saveFile: 'SAVE_ACTIVE_FILE',
        closeTab: 'CLOSE_ACTIVE_TAB',
      });
      if (actionType) raise({ type: actionType });
    },
    NAVIGATE_PREV_PANEL: (_event, { data, raise }) => {
      const currentIndex = ALL_PANELS.indexOf(data.selectedPanel);
      const newIndex = currentIndex === 0 ? ALL_PANELS.length - 1 : currentIndex - 1;
      raise({ type: 'SELECT_PANEL', panel: ALL_PANELS[newIndex] });
    },
    NAVIGATE_NEXT_PANEL: (_event, { data, raise }) => {
      const currentIndex = ALL_PANELS.indexOf(data.selectedPanel);
      const newIndex = currentIndex === ALL_PANELS.length - 1 ? 0 : currentIndex + 1;
      raise({ type: 'SELECT_PANEL', panel: ALL_PANELS[newIndex] });
    },
    FOCUS_SEARCH: (_event, { data, raise, tell, child }) => {
      const selectedText = _editorSelectionGetter?.();
      if (selectedText) tell(child('search'), { type: 'search.START', query: selectedText });
      raise({ type: 'SELECT_PANEL', panel: 'search' });
      return { data: { searchFocusTrigger: data.searchFocusTrigger + 1 } };
    },
    SEARCH_IN_FOLDER: ({ folder }, { data, tell, child, raise }) => {
      const relativePath = folder.startsWith(data.baseDirectory) ? folder.slice(data.baseDirectory.length + 1) : folder;
      tell(child('search'), {
        type: 'search.UPDATE_OPTIONS',
        options: { includePattern: `${relativePath}/**` },
      });
      raise({ type: 'SELECT_PANEL', panel: 'search' });
    },

    // ── Terminal panel / tab actions ──────────────────────────────────────────────────
    OPEN_TERMINAL: (_event, { data, read, tell, child }) => {
      const terminals = read(child('terminal'))?.data.terminals ?? [];
      const tabbedIds = getTabbedTerminalIds(data.openFiles);

      if (terminals.length === 0) {
        tell(child('terminal'), { type: 'terminal.CREATE', cwd: data.baseDirectory });
        return { data: { panelTerminalExpanded: true } };
      }

      if (!data.panelTerminalId) {
        const available = terminals.find((t) => !tabbedIds.has(t.id));
        if (available) {
          return { data: { panelTerminalId: available.id, panelTerminalExpanded: true } };
        }
        tell(child('terminal'), { type: 'terminal.CREATE', cwd: data.baseDirectory });
        return { data: { panelTerminalExpanded: true } };
      }

      return { data: { panelTerminalExpanded: !data.panelTerminalExpanded } };
    },
    OPEN_TERMINAL_TAB: (_event, { data, tell, child }) => {
      tell(child('terminal'), { type: 'terminal.CREATE', cwd: data.baseDirectory, target: 'tab' });
      saveTabs(data);
    },
    SHOW_TERMINAL: ({ terminalId }, { data, raise, tell }) => {
      const tab = data.openFiles.find((file) => 'isTerminal' in file && file.terminalInfo.id === terminalId);
      if (tab) {
        raise({ type: 'SELECT_TAB', path: tab.path });
        return;
      }
      const patch = { panelTerminalId: terminalId, panelTerminalExpanded: true };
      saveTabs({ ...data, ...patch });
      tell('host/application', { type: 'SHOW_SIDE_PANEL' });
      return { data: patch };
    },
    SELECT_PANEL_TERMINAL: ({ terminalId }, { data }) => {
      saveTabs({ ...data, panelTerminalId: terminalId });
      return { data: { panelTerminalId: terminalId } };
    },
    CLOSE_PANEL_TERMINAL: (_event, { data, tell, child }) => {
      if (data.panelTerminalId) {
        tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: data.panelTerminalId });
      }
      const patch = { panelTerminalId: null, panelTerminalExpanded: false };
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },
    TOGGLE_PANEL_TERMINAL: (_event, { data }) => {
      const panelTerminalExpanded = !data.panelTerminalExpanded;
      saveTabs({ ...data, panelTerminalExpanded });
      return { data: { panelTerminalExpanded } };
    },
    OPEN_TERMINAL_IN_TAB: ({ terminalId }, { data, read, tell, child }) => {
      const terminals = read(child('terminal'))?.data.terminals ?? [];
      const terminalInfo = terminals.find((t) => t.id === terminalId);
      if (!terminalInfo) return;

      tell(child('terminal'), { type: 'terminal.OPEN_TAB', terminalInfo });

      if (data.panelTerminalId === terminalId) {
        const tabbedIds = getTabbedTerminalIds(data.openFiles);
        tabbedIds.add(terminalId);
        const next = terminals.find((t) => !tabbedIds.has(t.id));
        const panelTerminalId = next?.id ?? null;
        saveTabs({ ...data, panelTerminalId });
        return { data: { panelTerminalId } };
      }
      saveTabs(data);
    },
    MOVE_TERMINAL_TO_PANEL: ({ path }, { data }) => {
      const file = data.openFiles.find((f) => f.path === path);
      if (!file || !('isTerminal' in file)) return;
      const terminalId = (file as Read<TerminalTab>).terminalInfo.id;
      const openFiles = (data.openFiles as CodeTab[]).filter((f) => f.path !== path);
      const activeFilePath =
        data.activeFilePath === path ? nextActiveFromHistory(data.tabViewHistory as string[], openFiles) : data.activeFilePath;
      const tabGroups = pruneEmptyTabGroups(openFiles, data.tabGroups, data.pendingPersistedMetadata);
      const patch: Partial<CodeContext> = {
        openFiles,
        activeFilePath,
        tabGroups,
        panelTerminalId: terminalId,
        panelTerminalExpanded: true,
        ...(data.pendingTerminalClose?.path === path ? { pendingTerminalClose: null } : {}),
      };
      saveTabs({ ...data, ...patch });
      return { data: patch };
    },

    // ── Quick Open ────────────────────────────────────────────────────────────────────
    TOGGLE_QUICK_OPEN: (_event, { data, tell, child }) => {
      const opening = !data.isQuickOpenVisible;
      if (opening) {
        tell(child('explorer'), { type: 'explorer.QUICK_OPEN_SEARCH', baseDirectory: data.baseDirectory });
      } else {
        tell(child('explorer'), { type: 'explorer.CANCEL_QUICK_OPEN_SEARCH' });
      }
      return {
        data: {
          isQuickOpenVisible: opening,
          quickOpenQuery: opening ? data.quickOpenQuery : '',
          quickOpenResults: opening ? data.quickOpenResults : [],
          quickOpenSelectedIndex: 0,
          quickOpenLoading: opening,
        },
      };
    },
    SHOW_QUICK_OPEN: (_event, { data, tell, child }) => {
      tell(child('explorer'), { type: 'explorer.QUICK_OPEN_SEARCH', baseDirectory: data.baseDirectory });
      return {
        data: {
          isQuickOpenVisible: true,
          quickOpenQuery: '',
          quickOpenResults: [],
          quickOpenSelectedIndex: 0,
          quickOpenLoading: true,
        },
      };
    },
    HIDE_QUICK_OPEN: (_event, { tell, child }) => {
      tell(child('explorer'), { type: 'explorer.CANCEL_QUICK_OPEN_SEARCH' });
      return {
        data: {
          isQuickOpenVisible: false,
          quickOpenQuery: '',
          quickOpenResults: [],
          quickOpenSelectedIndex: 0,
          quickOpenLoading: false,
        },
      };
    },
    UPDATE_QUICK_OPEN_QUERY: ({ query }) => ({
      data: { quickOpenQuery: query, quickOpenSelectedIndex: 0 },
    }),
    SELECT_QUICK_OPEN_RESULT: ({ index }, { data }) => {
      const maxIndex = Math.max(0, data.quickOpenResults.length - 1);
      return { data: { quickOpenSelectedIndex: Math.max(0, Math.min(index, maxIndex)) } };
    },
    OPEN_QUICK_OPEN_RESULT: ({ path }, { data, tell, child }) => {
      const recentlyOpenedFiles = addRecentFile(data.recentlyOpenedFiles as string[], path, data.baseDirectory);
      tell(child('explorer'), { type: 'explorer.CANCEL_QUICK_OPEN_SEARCH' });
      tell(child('explorer'), { type: 'explorer.OPEN_FILE', path });
      return {
        data: {
          recentlyOpenedFiles,
          isQuickOpenVisible: false,
          quickOpenQuery: '',
          quickOpenResults: [],
          quickOpenSelectedIndex: 0,
          quickOpenLoading: false,
        },
      };
    },

    // ── File actions ──────────────────────────────────────────────────────────────────
    SAVE_ACTIVE_FILE: (_event, { data, raise }) => {
      if (data.activeFilePath) raise({ type: 'SAVE_TAB', path: data.activeFilePath });
    },
    SAVE_TAB: ({ path }, { data, tell, child }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      if (!tab) return;

      if (tab.isDiff) {
        const file = tab as Read<OpenFile>;
        if (!isEditableDiff(file as OpenFile)) return;
        tell(child('explorer'), {
          type: 'explorer.WRITE_FILE',
          tab: path,
          path: file.gitFile!.path,
          checkoutOf: file.checkoutOf,
          content: file.content,
        });
        return;
      }

      if ('isAction' in tab && tab.isAction) {
        const actionId = path.replace('action:', '');
        tell(child('codeActions'), { type: 'codeActions.SAVE_ACTION', actionId, content: tab.content });
      } else if ('isPrompt' in tab && tab.isPrompt) {
        const promptId = path.replace('prompt:', '');
        tell(child('codePrompts'), { type: 'codePrompts.SAVE_PROMPT', promptId, content: tab.content });
      } else if (holdsFileText(tab)) {
        tell(child('explorer'), { type: 'explorer.WRITE_FILE', tab: path, path, content: tab.content });
      }
    },
    TAB_SAVE_ENDED: ({ path, failure }, { data, raise }) => {
      const tab = data.openFiles.find((f) => f.path === path);
      const said = failure === undefined ? undefined : `Could not save ${tab ? tabName(tab) : path}: ${failure}`;
      const told = said === undefined ? {} : { error: said };
      const pending = data.pendingEditedClose;
      if (!pending?.saving.includes(path)) return { data: told };

      const saving = pending.saving.filter((one) => one !== path);
      const why = said ?? pending.failure;
      // Made again rather than carried out, so text typed since it was asked for is asked about in its turn
      if (saving.length === 0 && why === undefined) raise(closeAgain(pending.closing, false));
      return {
        data: {
          ...told,
          pendingEditedClose: {
            closing: pending.closing,
            edited: pending.edited.filter((one) => data.openFiles.some((f) => f.path === one && f.modified)),
            saving,
            ...(why !== undefined && { failure: why }),
          },
        },
      };
    },
    LOAD_EXTERNAL_CHANGES: (_event, { data, tell, child, now }) => {
      const path = data.activeFilePath;
      const tab = data.openFiles.find((f) => f.path === path);
      if (!path || !tab) return;
      if (!tab.isDiff) {
        tell(child('explorer'), { type: 'explorer.RELOAD_FILE', path });
        return;
      }
      // A diff's tab holds the file as it was last read already, beside the text typed over it
      const { gitDiff, checkoutOf } = tab as OpenFile;
      if (!gitDiff) return;
      const openFiles = (data.openFiles as CodeTab[]).map((f) =>
        f.path === path
          ? {
              ...refreshedDiffTab({ ...(f as OpenFile), modified: false }, gitDiff, checkoutOf ?? data.baseDirectory, now),
              externallyModified: false,
              externalModificationTime: undefined,
              pendingSaveConflict: false,
            }
          : f,
      );
      return { data: { openFiles } };
    },
    CLOSE_ACTIVE_TAB: (_event, { data, raise }) => {
      if (data.activeFilePath) raise({ type: 'CLOSE_TAB', path: data.activeFilePath });
    },
    CLOSE_TAB: ({ path, discardEdits }, { data, tell, child }) => {
      const file = data.openFiles.find((f) => f.path === path);
      if (file && 'isTerminal' in file && file.isTerminal) {
        if (data.settings?.confirmTerminalClose ?? true) {
          const terminalInfo = (file as Read<TerminalTab>).terminalInfo;
          const name = terminalInfo.customTitle || terminalNameFor(terminalInfo.cwd) || terminalInfo.title;
          return { data: { pendingTerminalClose: { path, name } } };
        }
        if (data.settings?.closeTerminalOnTabClose ?? true) {
          tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: (file as Read<TerminalTab>).terminalInfo.id });
        }
      }
      const asked = discardEdits ? null : editedCloseOf(data.openFiles, { path });
      if (asked) return { data: { pendingEditedClose: asked } };
      tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path });
      const patch = removeTabPatch(data, path);
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next, true);
      return {
        data: {
          ...patch,
          ...(data.pendingTerminalClose?.path === path ? { pendingTerminalClose: null } : {}),
          pendingEditedClose: editedCloseOver(data, next.openFiles) as CodeContext['pendingEditedClose'],
        },
      };
    },
    SAVE_CLOSE_EDITED: (_event, { data, raise }) => {
      const pending = data.pendingEditedClose;
      if (!pending || pending.saving.length > 0) return;
      const asked = editedCloseOf(data.openFiles, pending.closing);
      if (!asked) {
        raise(closeAgain(pending.closing, false));
        return;
      }
      for (const path of asked.edited) raise({ type: 'SAVE_TAB', path });
      return { data: { pendingEditedClose: { ...asked, saving: asked.edited } } };
    },
    DISCARD_CLOSE_EDITED: (_event, { data, raise }) => {
      if (data.pendingEditedClose) raise(closeAgain(data.pendingEditedClose.closing, true));
    },
    CANCEL_CLOSE_EDITED: () => ({ data: { pendingEditedClose: null } }),
    CONFIRM_CLOSE_TERMINAL: (_event, { data, tell, child }) => {
      const pending = data.pendingTerminalClose;
      if (!pending) return;
      const { path } = pending;
      const file = data.openFiles.find((f) => f.path === path);
      if (!file) return { data: { pendingTerminalClose: null } };
      if ('isTerminal' in file && file.isTerminal && (data.settings?.closeTerminalOnTabClose ?? true)) {
        tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: (file as Read<TerminalTab>).terminalInfo.id });
      }
      tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path });
      const patch = removeTabPatch(data, path);
      const next = { ...data, ...patch, pendingTerminalClose: null };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next, true);
      return { data: { ...patch, pendingTerminalClose: null } };
    },
    CANCEL_CLOSE_TERMINAL: () => ({ data: { pendingTerminalClose: null } }),
    KILL_TERMINAL: ({ path }, { data, tell, child }) => {
      const file = data.openFiles.find((f) => f.path === path);
      if (!file || !('isTerminal' in file)) return;
      tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: (file as Read<TerminalTab>).terminalInfo.id });
      tell(child('explorer'), { type: 'explorer.CLOSE_FILE', path });
      const patch = removeTabPatch(data, path);
      const next = { ...data, ...patch };
      tell(child('commit'), { type: 'OPEN_DIFFS_CHANGED', openDiffs: openDiffRefsOf(next.openFiles) });
      saveTabs(next, true);
      return {
        data: {
          ...patch,
          ...(data.pendingTerminalClose?.path === path ? { pendingTerminalClose: null } : {}),
        },
      };
    },
    /**
     * **Settling writes nothing to storage.** Every real change persists through `saveTabs`, so leaving storage
     * alone means a tab that is still missing is still there to try again.
     */
    RESTORE_PERSISTED_TABS_SETTLED: (_event, { data, disarm }) => {
      disarm('restorePersistedTabsSettle');
      const updates = finalizeRestoreState(data);
      if (Object.keys(updates).length === 0) return;

      const openPaths = new Set(data.openFiles.map((file) => file.path));
      const missing = data.pendingTabOrder?.filter((tab) => !openPaths.has(tab.path)) ?? [];
      if (missing.length > 0) {
        console.info(`[Code Surface] ${missing.length} restored tab(s) have not arrived; they stay in storage for the next launch`);
      }
      return { data: updates };
    },
  },
  states: {
    canvas: {},
  },
});

export default codeState;
