// The code surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
// The tab shapes live here too, because the published state holds them.
import type { HotkeysMap, NavHistory, SurfaceInbox, TabGroup } from '@apackdev/sdk/fe';
import type { ActionEntity, PromptEntity } from '@apackdev/sdk';
import type { GitStatusFile } from '@apackdev/git';
import type { CodeSettings } from '../be/types.ts';
import type { GitDiff } from '#features/sourceControl/be/types.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import type { CodeInboxEvent, PanelType } from './inbox.ts';

export interface OpenFile {
  path: string;
  content: string;
  /** What the file held when it was opened or last saved. A diff has none when nothing on disk is beside it: a staged one's, or one of a file that is gone */
  originalContent?: string;
  modified: boolean;
  isDiff?: boolean;
  gitDiff?: GitDiff;
  gitFile?: Pick<GitStatusFile, 'path' | 'staged'>;
  /** For a diff, the folder it was opened over: `gitFile`'s path is from the top of the checkout that folder is in */
  checkoutOf?: string;
  externallyModified?: boolean;
  externalModificationTime?: Date;
  pendingSaveConflict?: boolean;
  isImage?: boolean;
  isVideo?: boolean;
  isBinary?: boolean;
  /** The file is text, but not UTF-8, so what is shown of it is only read: saving it would change the file's bytes */
  isOtherEncoding?: boolean;
  isRichText?: boolean;
  isPrDiff?: boolean;
  /** The deleted file this tab stands for: there's nothing to show in it */
  deletedFilePath?: string;
  isPinned?: boolean;
  groupId?: string;
  isPreview?: boolean;
}

export interface TerminalTab extends OpenFile {
  isTerminal: true;
  terminalInfo: TerminalInfo;
}

export interface QuickOpenResult {
  path: string;
  relativePath: string;
  name: string;
  type: 'file' | 'directory';
  extension?: string;
  score?: number;
  matchRanges?: Array<[number, number]>; // For highlighting matches
}

export interface ActionTab {
  path: string;
  content: string;
  modified: boolean;
  isAction: true;
  actionEntity: ActionEntity;
  // Include OpenFile properties to satisfy type constraints
  isDiff?: boolean;
  externallyModified?: boolean;
  externalModificationTime?: Date;
  pendingSaveConflict?: boolean;
  isPinned?: boolean;
  groupId?: string;
  isPreview?: boolean;
}

export interface PromptTab {
  path: string;
  content: string;
  modified: boolean;
  isPrompt: true;
  promptEntity: PromptEntity;
  // Include OpenFile properties to satisfy type constraints
  isDiff?: boolean;
  externallyModified?: boolean;
  externalModificationTime?: Date;
  pendingSaveConflict?: boolean;
  isPinned?: boolean;
  groupId?: string;
  isPreview?: boolean;
}

export type CodeContext = {
  /**
   * Whether this window is the one that keeps the app's layout (M5).
   *
   * Every window has its own copy of the window storage but they share its names, so two windows showing
   * this surface kept their tabs under one key: each restored the other's and each rewrote them. The shell
   * answers it on `SURFACE_STARTED` — the same fact it records the last-open surface by — and a popout
   * reads the layout and writes none. Defaults true, since a window that was never told is the only one.
   */
  ownsAppLayout: boolean;
  baseDirectory: string;
  openFiles: (OpenFile | TerminalTab | ActionTab | PromptTab)[];
  activeFilePath: string | null;
  isLoading: boolean;
  error: string | null;
  selectedPanel: PanelType;
  tabsRestored: boolean;
  pendingTabOrder: Array<{ path: string; order: number }> | undefined; // Track desired tab order during restoration
  pendingPersistedMetadata: Record<string, { groupId?: string; isPinned?: boolean; isPreview?: boolean }> | undefined; // Track metadata to apply after restoration
  // Tab groups state
  tabGroups: TabGroup[];
  // Quick open state
  isQuickOpenVisible: boolean;
  quickOpenQuery: string;
  quickOpenResults: QuickOpenResult[];
  quickOpenSelectedIndex: number;
  quickOpenLoading: boolean;
  recentlyOpenedFiles: string[];
  tabViewHistory: string[];
  hotkeys: HotkeysMap;
  settings: CodeSettings | undefined;
  pendingRevealLine: { filePath: string; line: number; column: number; lineText?: string } | null;
  searchFocusTrigger: number;
  panelTerminalId: string | null;
  panelTerminalExpanded: boolean;
  pendingTerminalTabIds: string[] | undefined;
  pendingTerminalClose: { path: string; name: string } | null;
  /**
   * A close waiting to be told what to do with text nobody has saved, of one tab or of every tab in a group. `edited`
   * are the tabs with such text, `saving` those being saved so the close can go on, and `failure` why one was not
   */
  pendingEditedClose: {
    closing: { path: string } | { groupId: string };
    edited: string[];
    saving: string[];
    failure?: string;
  } | null;
  panelNavHistory: NavHistory<PanelType>;
};

export type Contract = {
  state: CodeContext;
  inbox: SurfaceInbox<{ pack: CodeInboxEvent }>;
};
