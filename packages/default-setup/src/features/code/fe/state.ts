// The Code surface in one window: its open tabs, the panel beside them, and the folder that both are of. What a tab holds
// is in a state that runs for as long as the tab is open, and each panel has one of its own.
import type { Each, EventScope, Read } from '@apackdev/state';
import {
  canGoBack,
  canGoForward,
  confirm,
  createNavHistory,
  goBack,
  goForward,
  notify,
  processHotkeys,
  pushNavHistory,
  surfaceStorage,
  type HotkeyEvent,
  type HotkeysMap,
  type NavHistory,
  type SurfaceLifecycleEvent,
} from '@apackdev/sdk/fe';
import type { KeyboardShortcut } from '@apackdev/sdk/types';
import { randomId } from '@apackdev/sdk/utils/pure';
import type { StripGroup, TabMove } from '@apackdev/ui/design/TabStrip';
import {
  changeGroup,
  changeTab,
  closeTabs,
  dropTabs,
  groupTab,
  keepTab,
  loadTabs,
  moveTabs,
  nextGroupName,
  noTabs,
  openTab,
  reopenTab,
  saveTabs,
  showTab,
  ungroupTabs,
  type Tabs,
} from '@apackdev/ui/tabs';
import type { OutgoingCodeEvents } from '#features/code/be/contract.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { terminalSpokenOf } from '#features/terminal/terminal-name.ts';
import { ref } from '#generated/ref.ts';
import { state, type PackNet } from '#generated/state.ts';
import type { CodeSettings } from '../be/types.ts';
import { actionsState } from './features/actions/state.ts';
import { commitState, type CommitReport } from './features/commit/state.ts';
import { explorerState, type CodeExplorerReport, type QuickOpenResult } from './features/explorer/state.ts';
import { githubState } from './features/github/state.ts';
import { promptsState } from './features/prompts/state.ts';
import { pullRequestState, type CodePullRequestReport } from './features/pull-request/state.ts';
import { searchState } from './features/search/state.ts';
import { terminalState, type CodeTerminalReport } from './features/terminal/state.ts';
import type { CodeInboxEvent, PanelType } from './inbox.ts';
import { diffState, pullRequestDiffState, type DiffReport } from './tabs/diff.ts';
import type { TextEvent } from './tabs/edited-text.ts';
import { fileState, type FileReport, type Place } from './tabs/file.ts';
import { scriptState, type ScriptReport } from './tabs/script.ts';
import {
  allTabs,
  deletedTab,
  diffTab,
  fileTab,
  fileTabs,
  isStoredTab,
  nameOf,
  panelTerminalOf,
  pullRequestTab,
  scriptTab,
  storedTabs,
  terminalTab,
  type CodeTab,
  type TabOf,
} from './tabs/tabs.ts';
import { isAtOrUnder, movedPath, patternOf } from './utils/file-paths.ts';
import { addRecentFile, loadRecentFiles } from './utils/recent-files.ts';
import { terminalPool, viewSettingsOf } from './utils/terminal-pool.ts';

const storage = surfaceStorage(ref('code'));

const ALL_PANELS: PanelType[] = ['explorer', 'search', 'commit', 'pr', 'actions', 'prompts'];

/** What is selected in the editor in front, which the canvas says while it is drawn: the state has no editor to ask */
let selectedText: (() => string) | null = null;
export function setEditorSelectionGetter(getter: (() => string) | null) {
  selectedText = getter;
}

/** A close that waits to be told what becomes of text nobody saved */
interface Closing {
  /** The tabs to close, those without such text among them */
  ids: readonly string[];
  /** Those being saved, after which the close is made */
  saving: readonly string[];
  /** Why one was not saved */
  failure?: string;
}

export interface CodeData {
  /**
   * Whether this window keeps the app's layout, which the shell says as the surface starts. Every window reads the tabs as
   * they were stored, and this one alone stores them
   */
  ownsAppLayout: boolean;
  baseDirectory: string;
  tabs: Tabs<CodeTab>;
  /** The ids of the open tabs of each kind that a state runs for */
  files: readonly string[];
  diffs: readonly string[];
  pullRequestDiffs: readonly string[];
  scripts: readonly string[];
  closing: Closing | null;
  selectedPanel: PanelType;
  panelNavHistory: NavHistory<PanelType>;
  /** The terminal below the panel, which is none that is in a tab, and whether that part is open */
  panelTerminal: { id?: string; isExpanded: boolean };
  isQuickOpenVisible: boolean;
  quickOpenQuery: string;
  quickOpenResults: QuickOpenResult[];
  quickOpenSelectedIndex: number;
  quickOpenLoading: boolean;
  recentlyOpenedFiles: string[];
  hotkeys: HotkeysMap;
  settings: CodeSettings | undefined;
  /** Raised to put the focus into the search box */
  searchFocusTrigger: number;
}

/** A file to open. With `checkoutOf`, `path` is as git names it, from the top of the checkout that folder is in */
interface OpenedFile {
  path: string;
  checkoutOf?: string;
  /** Where in it to go */
  at?: Place;
  editorMode?: 'richText' | 'plainText';
}

type CodeChildReports =
  | (FileReport & { from: string })
  | (DiffReport & { from: string })
  | (ScriptReport & { from: string })
  | CodeExplorerReport
  | CodeTerminalReport
  | CommitReport
  | CodePullRequestReport;

export type CodeEvent =
  | OutgoingCodeEvents
  | CodeInboxEvent
  | CodeChildReports
  | SurfaceLifecycleEvent
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: CodeSettings }
  // Tabs
  | ({ type: 'OPEN_FILE' } & OpenedFile)
  | { type: 'SELECT_TAB'; id: string }
  /** A preview stays */
  | { type: 'KEEP_TAB'; id: string }
  | { type: 'MOVE_TAB'; move: TabMove }
  | { type: 'GROUP_TAB'; id: string }
  | { type: 'CHANGE_GROUP'; id: string; change: Partial<Omit<StripGroup, 'id'>> }
  | { type: 'UNGROUP_TABS'; id: string }
  /** Asks first where text would go that nobody saved, unless it is to go, and where a terminal would end, unless that was confirmed */
  | { type: 'CLOSE_TABS'; ids: readonly string[]; discardEdits?: boolean; isConfirmed?: boolean }
  | { type: 'CLOSE_ACTIVE_TAB' }
  | { type: 'REOPEN_TAB' }
  | { type: 'SAVE_CLOSING' }
  | { type: 'DISCARD_CLOSING' }
  | { type: 'CANCEL_CLOSING' }
  | { type: 'SAVE_TAB'; id: string }
  | { type: 'SAVE_ACTIVE_FILE' }
  /** Takes what is on disk in place of what was typed into a tab */
  | { type: 'TAKE_FROM_DISK'; id: string }
  // Terminals
  | { type: 'OPEN_TERMINAL' }
  | { type: 'OPEN_TERMINAL_TAB' }
  | { type: 'SELECT_PANEL_TERMINAL'; terminalId: string }
  | { type: 'CLOSE_PANEL_TERMINAL' }
  | { type: 'TOGGLE_PANEL_TERMINAL' }
  | { type: 'OPEN_TERMINAL_IN_TAB'; terminalId: string }
  | { type: 'MOVE_TERMINAL_TO_PANEL'; terminalId: string }
  // The panel
  | HotkeyEvent
  | { type: 'NAVIGATE_BACK' }
  | { type: 'NAVIGATE_FORWARD' }
  | { type: 'NAVIGATE_PREV_PANEL' }
  | { type: 'NAVIGATE_NEXT_PANEL' }
  | { type: 'FOCUS_SEARCH' }
  | { type: 'SEARCH_IN_FOLDER'; folder: string }
  // Quick open
  | { type: 'TOGGLE_QUICK_OPEN' }
  | { type: 'SHOW_QUICK_OPEN' }
  | { type: 'HIDE_QUICK_OPEN' }
  | { type: 'UPDATE_QUICK_OPEN_QUERY'; query: string }
  | { type: 'SELECT_QUICK_OPEN_RESULT'; index: number }
  | { type: 'OPEN_QUICK_OPEN_RESULT'; path: string };

export type CodeShape = {
  data: CodeData;
  calls: {
    codeStart: 'single';
    /** Where a file that git names is, which is opened then */
    findFile: { readonly many: OpenedFile & { checkoutOf: string } };
    confirmClose: { readonly single: { id: string; name: string } };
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
    file: Each<typeof fileState>;
    diff: Each<typeof diffState>;
    pullRequestDiff: Each<typeof pullRequestDiffState>;
    script: Each<typeof scriptState>;
  };
};

type CodeScope = EventScope<CodeShape, '', CodeEvent, PackNet>;
type Data = Read<CodeData>;

const tabWith = (tabs: Read<Tabs<CodeTab>>, id: string | undefined): Read<CodeTab> | undefined => tabs.tabs.find((tab) => tab.id === id);

const tabOf = <Kind extends CodeTab['kind']>({ tabs }: Data, kind: Kind, id: string): Read<TabOf<Kind>> => {
  const tab = tabWith(tabs, id);
  if (tab?.kind !== kind) throw new Error(`The tab ${id} is open as no ${kind}`);
  return tab as Read<TabOf<Kind>>;
};

/** These tabs, the states that run for them, and a close that waits for an answer, for as long as it would drop text */
function withTabs(
  data: Data,
  tabs: Tabs<CodeTab>,
): Pick<CodeData, 'tabs' | 'files' | 'diffs' | 'pullRequestDiffs' | 'scripts' | 'closing'> {
  const idsOf = (kind: CodeTab['kind']) => tabs.tabs.filter((tab) => tab.kind === kind).map((tab) => tab.id);
  const isAsked = data.closing?.ids.some((id) => tabWith(tabs, id)?.isUnsaved);
  return {
    tabs,
    files: idsOf('file'),
    diffs: idsOf('diff'),
    pullRequestDiffs: idsOf('pull-request'),
    scripts: idsOf('script'),
    closing: isAsked ? data.closing : null,
  };
}

/** Opens a tab, a preview where those are wanted, and brings it up */
const opened = (data: Data, tab: CodeTab) => ({
  data: withTabs(data, openTab(data.tabs, { ...tab, isPreview: data.settings?.enablePreview ?? true })),
});

/** Opens a tab that stays. The preview there is goes with it, as with any other */
const openedToStay = (data: Data, tab: CodeTab) => ({
  data: withTabs(data, keepTab(openTab(data.tabs, { ...tab, isPreview: true }), tab.id)),
});

/** Opens the code of an action or a prompt, and reads it again where it is open: it is edited elsewhere in the app too */
function openScript({ data, tell, child }: CodeScope, tab: TabOf<'script'>) {
  const there = data.tabs.tabs.find(({ id }) => id === tab.id);
  if (there) tell(child('script', tab.id), { type: 'READ' });
  return openedToStay(data, there ? { ...tab, name: nameOf(there) } : tab);
}

/** Opens a terminal in a tab, and gives the panel another where it had that one */
function terminalInTab(data: Data, terminal: Read<TerminalInfo>, terminals: readonly Read<TerminalInfo>[] = []) {
  const next = openedToStay(data, terminalTab(terminal)).data;
  return { data: { ...next, panelTerminal: { ...data.panelTerminal, id: panelTerminalOf(terminals, next.tabs, data.panelTerminal.id) } } };
}

/** Tells the state that holds a tab's text, where the tab is of one */
function tellText({ tell, child }: CodeScope, tab: Read<CodeTab> | undefined, event: TextEvent): void {
  if (tab?.kind === 'file') tell(child('file', tab.id), event);
  else if (tab?.kind === 'diff') tell(child('diff', tab.id), event);
  else if (tab?.kind === 'script') tell(child('script', tab.id), event);
}

/** Tells the panels which of them is shown. One that comes up is brought up to date */
function panelShown({ tell, child }: CodeScope, panel: PanelType | undefined, isNew: boolean): void {
  tell(child('pr'), { type: 'SYNC_PANEL_SHOWN', isPanelShown: panel === 'pr' });
  tell(child('commit'), { type: panel === 'commit' ? 'commit.SHOWN' : 'commit.HIDDEN' });
  if (!isNew) return;
  if (panel === 'commit') tell(child('commit'), { type: 'commit.REFRESH_STATUS' });
  else if (panel === 'pr') tell(child('pr'), { type: 'pr.REFRESH_STATUS' });
}

/** What of the settings is read outside the data: the terminals' views are pooled for the whole window */
function drawTerminalsAs(settings: CodeSettings | undefined): void {
  terminalPool.setCopyOnSelect(settings?.copyOnSelect === true);
  terminalPool.setViewSettings(viewSettingsOf(settings));
}

function hotkeysOf(settings: CodeSettings | undefined, fallback: Read<HotkeysMap>): HotkeysMap {
  const set = Object.entries(settings?.hotkeys ?? {}).filter((entry): entry is [string, KeyboardShortcut] => Boolean(entry[1]));
  return set.length > 0 ? Object.fromEntries(set) : { ...fallback };
}

const PANEL_TERMINAL = 'panel-terminal';

function keptPanelTerminal(): CodeData['panelTerminal'] {
  try {
    const { id, isExpanded } = JSON.parse(storage.get(PANEL_TERMINAL) ?? '{}');
    return typeof id === 'string' ? { id, isExpanded: isExpanded === true } : { isExpanded: false };
  } catch (error) {
    console.error('Failed to read which terminal the panel showed:', error);
    return { isExpanded: false };
  }
}

const NO_QUICK_OPEN = {
  isQuickOpenVisible: false,
  quickOpenQuery: '',
  quickOpenResults: [],
  quickOpenSelectedIndex: 0,
  quickOpenLoading: false,
} satisfies Partial<CodeData>;

const codeState = state<CodeShape, CodeEvent>()({
  data: {
    ownsAppLayout: false,
    baseDirectory: '',
    tabs: noTabs(),
    files: [],
    diffs: [],
    pullRequestDiffs: [],
    scripts: [],
    closing: null,
    selectedPanel: 'explorer',
    panelNavHistory: createNavHistory<PanelType>('explorer'),
    panelTerminal: { isExpanded: false },
    ...NO_QUICK_OPEN,
    recentlyOpenedFiles: [],
    hotkeys: {},
    settings: undefined,
    searchFocusTrigger: 0,
  },
  starts: (start) => ({
    explorer: explorerState,
    terminal: terminalState,
    search: searchState,
    commit: commitState,
    pr: pullRequestState,
    codeActions: actionsState,
    codePrompts: promptsState,
    github: githubState,
    file: start(fileState, { each: 'files', given: (id, data) => ({ path: tabOf(data, 'file', id).path }) }),
    diff: start(diffState, {
      each: 'diffs',
      given: (id, data) => {
        const { folder, path, isStaged } = tabOf(data, 'diff', id);
        return { folder, path, isStaged };
      },
    }),
    pullRequestDiff: start(pullRequestDiffState, {
      each: 'pullRequestDiffs',
      given: (id, data) => {
        const { folder, path, baseBranch, headBranch, prNumber } = tabOf(data, 'pull-request', id);
        return { of: { folder, path, baseBranch, headBranch, prNumber } };
      },
    }),
    script: start(scriptState, { each: 'scripts', given: (id, data) => ({ of: tabOf(data, 'script', id).of, id }) }),
  }),
  /** The views of the terminals live as long as the surface, and other programs may have changed files while the window was left */
  setup: ({ tell }) => {
    const checkFiles = () => tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES', by: 'window' });
    globalThis.window?.addEventListener('focus', checkFiles);
    return () => {
      globalThis.window?.removeEventListener('focus', checkFiles);
      terminalPool.disposeAll();
    };
  },
  loads: (load) => ({
    tabsStored: load({
      from: ['ownsAppLayout', 'tabs'],
      args: ({ ownsAppLayout, tabs }) => ownsAppLayout && storedTabs(tabs),
      work: (tabs) => saveTabs(storage, 'open-tabs', tabs),
      done: () => {},
    }),
    panelTerminalStored: load({
      from: ['ownsAppLayout', 'panelTerminal'],
      args: ({ ownsAppLayout, panelTerminal }) => ownsAppLayout && panelTerminal,
      work: (panelTerminal) => storage.set(PANEL_TERMINAL, JSON.stringify(panelTerminal)),
      done: () => {},
    }),
  }),
  calls: ({ single, many }) => ({
    codeStart: single('code', 'GET_CODE_START', {
      done: (outcome, { data, tell, child }) => {
        if (!outcome.ok) return;
        const { settings, openedDirectory } = outcome.value;
        const baseDirectory = outcome.value.baseDirectory || '';
        drawTerminalsAs(settings);

        tell(child('explorer'), { type: 'CODE_STARTED', data: { baseDirectory: baseDirectory || null } });
        tell(child('terminal'), { type: 'CODE_STARTED', baseDirectory, settings });
        tell(child('search'), { type: 'CODE_STARTED', baseDirectory });
        tell(child('commit'), { type: 'CODE_STARTED', directory: baseDirectory, openedDirectory: openedDirectory ?? baseDirectory });
        tell(child('pr'), { type: 'CODE_STARTED', directory: baseDirectory });

        // The window may have been away: what is open is as it is now, and shown in the tree, the one in front last
        const { tabs, active } = data.tabs;
        for (const tab of tabs.toSorted((a, b) => Number(a.id === active) - Number(b.id === active))) {
          if (tab.kind === 'diff') tell(child('diff', tab.id), { type: 'READ' });
          if (tab.kind !== 'file') continue;
          tell(child('file', tab.id), { type: 'CONNECTED' });
          tell(child('explorer'), { type: 'explorer.REVEAL_IN_TREE', path: tab.path });
        }
        return {
          data: {
            baseDirectory,
            recentlyOpenedFiles: loadRecentFiles(baseDirectory),
            settings,
            hotkeys: hotkeysOf(settings, data.hotkeys),
          },
        };
      },
    }),
    findFile: many('code', 'resolvePath', {
      args: ({ path, checkoutOf }) => ({ path, checkoutOf }),
      done: (outcome, { input: { path, at, editorMode }, raise }) => {
        if (outcome.ok) raise({ type: 'OPEN_FILE', path: outcome.value, at, editorMode });
        else notify({ kind: 'error', title: `Could not open ${path.split('/').at(-1)}`, text: outcome.failure.message });
      },
    }),
    confirmClose: single({
      args: ({ name }) => ({ name }),
      work: ({ name }) => confirm({ title: `Close terminal "${name}"?`, action: 'Close', danger: true }),
      done: (outcome, { input: { id }, raise }) => {
        if (outcome.ok && outcome.value) raise({ type: 'CLOSE_TABS', ids: [id], isConfirmed: true });
      },
    }),
  }),
  on: {
    // ── The window's start, and its settings ──────────────────────────────────────────
    SURFACE_STARTED: ({ ownsAppLayout }, { data, cancel, call }) => {
      cancel('codeStart');
      call('codeStart');
      return {
        data: {
          ownsAppLayout: ownsAppLayout !== false,
          ...withTabs(data, loadTabs(storage, 'open-tabs', isStoredTab)),
          panelTerminal: keptPanelTerminal(),
        },
      };
    },
    BASE_DIRECTORY_CHANGED: (_event, { cancel, call }) => {
      cancel('codeStart');
      call('codeStart');
    },
    FEATURE_SETTINGS_UPDATED: ({ settings }, { data, tell, child }) => {
      drawTerminalsAs(settings);
      tell(child('terminal'), { type: 'SYNC_SETTINGS', settings });
      return { data: { settings, hotkeys: hotkeysOf(settings, data.hotkeys) } };
    },
    SURFACE_ACTIVATED: (_event, scope) => {
      const { data, tell, child } = scope;
      tell(child('terminal'), { type: 'terminal.REFRESH_LIST' });
      panelShown(scope, data.selectedPanel, false);
    },
    SURFACE_DEACTIVATED: (_event, scope) => panelShown(scope, undefined, false),

    // ── News and requests, each for the panel it is of ────────────────────────────────
    'terminal.CREATE': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.CREATED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.CLIPBOARD': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.BELL': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.NOTIFIED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.PROGRESS': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.TITLED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.CLOSED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.CRASHED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.RESIZED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.RESTARTED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.RENAMED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.CWD_CHANGED': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.KEPT': (event, { tell, child }) => tell(child('terminal'), event),
    'terminal.STATUS': (event, { tell, child }) => tell(child('terminal'), event),
    'github.ACCOUNT_CHANGED': (event, { tell, child }) => tell(child('github'), event),
    'explorer.SET_BASE_DIRECTORY': (event, { tell, child }) => tell(child('explorer'), event),
    'explorer.OPEN_FILE': ({ path }, { raise }) => {
      raise({ type: 'OPEN_FILE', path });
      raise({ type: 'SELECT_PANEL', panel: 'explorer' });
    },
    'codeActions.OPEN_ACTION': ({ actionId }, scope) => openScript(scope, scriptTab('action', actionId)),
    'codePrompts.OPEN_PROMPT': ({ promptId }, scope) => openScript(scope, scriptTab('prompt', promptId)),
    'repository.CHANGED': (event, { data, tell, child }) => {
      for (const tab of data.tabs.tabs) {
        if (tab.kind === 'diff' && tab.folder === event.directory) tell(child('diff', tab.id), { type: 'CHANGED', changed: event.changed });
      }
      // The panels are of the folder this window shows: another folder's news is of one it has left, or has yet to ask about
      if (event.directory !== data.baseDirectory) return;
      tell(child('commit'), event);
      // The commits and the branches are all of a repository a pull request is read from
      if (event.changed.history || event.changed.refs) tell(child('pr'), { type: 'repository.CHANGED' });
    },

    // ── What the tabs' states report ──────────────────────────────────────────────────
    TEXT_MARKED: ({ from, isUnsaved, isBehind }, { data, raise }) => {
      const marked = changeTab(data.tabs, from, { isUnsaved, isBehind });
      const next = withTabs(data, isUnsaved ? keepTab(marked, from) : marked);
      // Asked for anew, so that text typed since is asked about in its turn
      if (data.closing && !next.closing) raise({ type: 'CLOSE_TABS', ids: data.closing.ids });
      return { data: next };
    },
    SAVED: ({ from, failure }, { data }) => {
      const tab = tabWith(data.tabs, from);
      const title = `Could not save ${tab ? nameOf(tab) : 'the file'}`;
      if (!data.closing?.saving.includes(from)) {
        if (failure !== undefined) notify({ kind: 'error', title, text: failure });
        return;
      }
      const saving = data.closing.saving.filter((id) => id !== from);
      const why = failure === undefined ? data.closing.failure : `${title}: ${failure}`;
      return { data: { closing: { ids: data.closing.ids, saving, ...(why !== undefined && { failure: why }) } } };
    },
    /** One that nobody looked at goes, as the tabs of the last time do whose file is gone by now. In front it says why it is empty */
    NOT_THERE: ({ from }, { data }) => {
      if (!data.tabs.seen.includes(from)) return { data: withTabs(data, dropTabs(data.tabs, [from])) };
    },
    NAMED: ({ from, name }, { data }) => ({ data: { tabs: changeTab(data.tabs, from, { name }) } }),
    /** Source Control says what can be done about it, for the repository it shows */
    DIFF_FAILED: ({ from, title, failure }, { data, tell, child }) => {
      const tab = tabWith(data.tabs, from);
      const isPanels = tab?.kind === 'diff' && tab.folder === data.baseDirectory;
      if (isPanels) tell(child('commit'), { type: 'CHILD_ERROR', failure });
      if (title !== undefined && (!isPanels || data.selectedPanel !== 'commit')) notify({ kind: 'error', title, text: failure.message });
    },

    // ── What the panels report ────────────────────────────────────────────────────────
    EXPLORER_FILE_DELETED: ({ path }, { data }) => {
      const gone = fileTabs(data.tabs).filter((tab) => isAtOrUnder(tab.path, path));
      if (gone.length > 0)
        return {
          data: withTabs(
            data,
            dropTabs(
              data.tabs,
              gone.map((tab) => tab.id),
            ),
          ),
        };
    },
    /** A tab follows its file: what is typed into it is saved where the file is, and the file is watched there */
    EXPLORER_FILES_MOVED: ({ moved }, { data, tell, child }) => {
      const files = fileTabs(data.tabs);
      const moves = files.map((tab) => ({ tab, to: movedPath(tab.path, moved) })).filter(({ tab, to }) => tab.path !== to);
      if (moves.length === 0) return;
      // A tab already at the new place was of a file that is not there: nothing is moved onto one that is
      const replaced = files.filter((tab) => moves.some(({ to }) => to === tab.path) && !moves.some((move) => move.tab.id === tab.id));
      let tabs = dropTabs(
        data.tabs,
        replaced.map((tab) => tab.id),
      );
      for (const { tab, to } of moves) {
        tabs = changeTab(tabs, tab.id, { path: to });
        if (data.files.includes(tab.id)) tell(child('file', tab.id), { type: 'MOVED', path: to });
      }
      return { data: withTabs(data, tabs) };
    },
    EXPLORER_BASE_DIRECTORY_SET: ({ path }, { tell, child }) => {
      tell(child('search'), { type: 'search.DIRECTORY_CHANGED', baseDirectory: path });
      tell(child('terminal'), { type: 'SYNC_BASE_DIRECTORY', baseDirectory: path });
      return { data: { baseDirectory: path, recentlyOpenedFiles: loadRecentFiles(path) } };
    },
    EXPLORER_QUICK_OPEN_RESULTS: ({ results }, { data }) => {
      if (data.isQuickOpenVisible) return { data: { quickOpenResults: results, quickOpenLoading: false } };
    },
    EXPLORER_QUICK_OPEN_ERROR: () => ({ data: { quickOpenLoading: false } }),
    /** Those that have ended take their tabs with them, and a tab says what its terminal is called by now */
    TERMINALS_CHANGED: ({ terminals }, { data }) => {
      const ended = allTabs(data.tabs).filter((tab) => tab.kind === 'terminal' && !terminals.some(({ id }) => id === tab.id));
      let tabs = dropTabs(
        data.tabs,
        ended.map((tab) => tab.id),
        'seen',
      );
      for (const terminal of terminals) tabs = changeTab(tabs, terminal.id, { name: terminalTab(terminal).name });
      const id = panelTerminalOf(terminals, tabs, data.panelTerminal.id);
      return { data: { ...withTabs(data, tabs), panelTerminal: { ...data.panelTerminal, id } } };
    },
    TERMINAL_CREATED_FOR_WINDOW: ({ terminalInfo, target }, { data, read, child }) =>
      target === 'tab'
        ? terminalInTab(data, terminalInfo, read(child('terminal'))?.data.terminals)
        : { data: { panelTerminal: { id: terminalInfo.id, isExpanded: true } } },
    OPEN_DIFF: ({ folder, path, isStaged }, scope) => {
      const { data, tell, child } = scope;
      const tab = diffTab(folder, path, isStaged);
      if (data.diffs.includes(tab.id)) tell(child('diff', tab.id), { type: 'READ' });
      return opened(data, tab);
    },
    OPEN_FILE_TAB: ({ file }, { data, raise }) => {
      if (file.status === 'deleted') return opened(data, deletedTab(data.baseDirectory, file.path));
      raise({ type: 'OPEN_FILE', path: file.path, checkoutOf: data.baseDirectory });
    },
    PR_OPEN_DIFF: ({ of }, { data, tell, child }) => {
      const tab = pullRequestTab(of);
      if (data.pullRequestDiffs.includes(tab.id)) tell(child('pullRequestDiff', tab.id), { type: 'READ' });
      return opened(data, tab);
    },
    PR_OPEN_FILE: ({ path, checkoutOf }, { raise }) => raise({ type: 'OPEN_FILE', path, checkoutOf }),
    PR_SELECT_PANEL: ({ panel }, { raise }) => raise({ type: 'SELECT_PANEL', panel }),

    // ── Tabs ──────────────────────────────────────────────────────────────────────────
    OPEN_FILE: ({ path, checkoutOf, at, editorMode }, { data, tell, child, call, raise }) => {
      if (checkoutOf !== undefined) {
        call('findFile', { path, checkoutOf, at, editorMode });
        raise({ type: 'SELECT_PANEL', panel: 'explorer' });
        return;
      }
      // One that was closed is opened as the same tab, whose place is not kept twice then
      const there = fileTabs(data.tabs).find((tab) => tab.path === path);
      const tab = there ? { ...fileTab(path), id: there.id } : fileTab(path);
      if (data.files.includes(tab.id)) tell(child('file', tab.id), { type: 'READ' });
      if (at) tell(child('file', tab.id), { type: 'GO_TO', place: at });
      tell(child('explorer'), { type: 'explorer.REVEAL_IN_TREE', path });

      const isMarkdown = path.toLowerCase().endsWith('.md');
      const isRichText = editorMode ? editorMode === 'richText' : isMarkdown && data.settings?.mdEditorDefault === true;
      // Text nobody saved stays in the editor it was typed in, unless the other one is asked for
      const keepsEditor = there?.isUnsaved === true && !editorMode;
      return {
        data: {
          ...opened(data, { ...tab, isRichText: keepsEditor ? there.isRichText : isRichText }).data,
          recentlyOpenedFiles: addRecentFile(data.recentlyOpenedFiles, path, data.baseDirectory),
        },
      };
    },
    SELECT_TAB: ({ id }, { data }) => ({ data: { tabs: showTab(data.tabs, id) } }),
    KEEP_TAB: ({ id }, { data }) => ({ data: { tabs: keepTab(data.tabs, id) } }),
    MOVE_TAB: ({ move }, { data }) => ({ data: { tabs: moveTabs(data.tabs, move) } }),
    GROUP_TAB: ({ id }, { data }) => ({
      data: { tabs: groupTab(data.tabs, id, { id: randomId(), name: nextGroupName(data.tabs.groups) }) },
    }),
    CHANGE_GROUP: ({ id, change }, { data }) => ({ data: { tabs: changeGroup(data.tabs, id, change) } }),
    UNGROUP_TABS: ({ id }, { data }) => ({ data: { tabs: ungroupTabs(data.tabs, id) } }),
    CLOSE_ACTIVE_TAB: (_event, { data, raise }) => {
      if (data.tabs.active !== undefined) raise({ type: 'CLOSE_TABS', ids: [data.tabs.active] });
    },
    CLOSE_TABS: ({ ids, discardEdits, isConfirmed }, { data, read, tell, child, call }) => {
      const closing = data.tabs.tabs.filter((tab) => ids.includes(tab.id));
      if (closing.length === 0) return;
      if (!discardEdits && closing.some((tab) => tab.isUnsaved)) return { data: { closing: { ids, saving: [] } } };
      const [tab] = closing;
      // Several at once close their tabs alone, and the terminals among them run on
      if (closing.length === 1 && tab.kind === 'terminal') {
        if (!isConfirmed && (data.settings?.confirmTerminalClose ?? true)) {
          const terminal = read(child('terminal'))?.data.terminals.find(({ id }) => id === tab.id);
          call('confirmClose', { id: tab.id, name: terminal ? terminalSpokenOf(terminal) : tab.name });
          return;
        }
        if (data.settings?.closeTerminalOnTabClose ?? true) tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: tab.id });
      }
      return { data: { ...withTabs(data, closeTabs(data.tabs, ids)), closing: null } };
    },
    REOPEN_TAB: (_event, { data }) => {
      const tabs = reopenTab(data.tabs);
      // What was typed into it went as it closed
      return {
        data: withTabs(data, tabs.active === undefined ? tabs : changeTab(tabs, tabs.active, { isUnsaved: false, isBehind: false })),
      };
    },
    SAVE_CLOSING: (_event, scope) => {
      const { data } = scope;
      if (!data.closing || data.closing.saving.length > 0) return;
      const { ids } = data.closing;
      const unsaved = data.tabs.tabs.filter((tab) => ids.includes(tab.id) && tab.isUnsaved);
      for (const tab of unsaved) tellText(scope, tab, { type: 'SAVE' });
      return { data: { closing: { ids, saving: unsaved.map((tab) => tab.id) } } };
    },
    DISCARD_CLOSING: (_event, { data, raise }) => {
      if (data.closing) raise({ type: 'CLOSE_TABS', ids: data.closing.ids, discardEdits: true });
    },
    CANCEL_CLOSING: () => ({ data: { closing: null } }),
    SAVE_TAB: ({ id }, scope) => tellText(scope, tabWith(scope.data.tabs, id), { type: 'SAVE' }),
    SAVE_ACTIVE_FILE: (_event, scope) => tellText(scope, tabWith(scope.data.tabs, scope.data.tabs.active), { type: 'SAVE' }),
    TAKE_FROM_DISK: ({ id }, scope) => tellText(scope, tabWith(scope.data.tabs, id), { type: 'TAKE_FROM_DISK' }),

    // ── Terminals ─────────────────────────────────────────────────────────────────────
    OPEN_TERMINAL: (_event, { data, tell, child }) => {
      const { id, isExpanded } = data.panelTerminal;
      if (id === undefined) tell(child('terminal'), { type: 'terminal.CREATE', cwd: data.baseDirectory });
      return { data: { panelTerminal: { id, isExpanded: id === undefined || !isExpanded } } };
    },
    OPEN_TERMINAL_TAB: (_event, { data, tell, child }) =>
      tell(child('terminal'), { type: 'terminal.CREATE', cwd: data.baseDirectory, target: 'tab' }),
    SHOW_TERMINAL: ({ terminalId }, { data, raise, tell }) => {
      if (tabWith(data.tabs, terminalId)) return raise({ type: 'SELECT_TAB', id: terminalId });
      tell({ surface: 'host/application' }, { type: 'SHOW_SIDE_PANEL' });
      return { data: { panelTerminal: { id: terminalId, isExpanded: true } } };
    },
    SELECT_PANEL_TERMINAL: ({ terminalId }, { data }) => ({ data: { panelTerminal: { ...data.panelTerminal, id: terminalId } } }),
    CLOSE_PANEL_TERMINAL: (_event, { data: { panelTerminal }, tell, child }) => {
      if (panelTerminal.id !== undefined) tell(child('terminal'), { type: 'terminal.CLOSE', terminalId: panelTerminal.id });
      return { data: { panelTerminal: { isExpanded: false } } };
    },
    TOGGLE_PANEL_TERMINAL: (_event, { data: { panelTerminal } }) => ({
      data: { panelTerminal: { ...panelTerminal, isExpanded: !panelTerminal.isExpanded } },
    }),
    OPEN_TERMINAL_IN_TAB: ({ terminalId }, { data, read, child }) => {
      const terminals = read(child('terminal'))?.data.terminals;
      const terminal = terminals?.find(({ id }) => id === terminalId);
      return terminal && terminalInTab(data, terminal, terminals);
    },
    MOVE_TERMINAL_TO_PANEL: ({ terminalId }, { data }) => ({
      data: { ...withTabs(data, dropTabs(data.tabs, [terminalId], 'seen')), panelTerminal: { id: terminalId, isExpanded: true } },
    }),

    // ── The panel beside the tabs ─────────────────────────────────────────────────────
    SELECT_PANEL: ({ panel: asked }, scope) => {
      const { data } = scope;
      const panel = ALL_PANELS.includes(asked) ? asked : 'explorer';
      panelShown(scope, panel, true);
      return { data: { selectedPanel: panel, panelNavHistory: pushNavHistory(data.panelNavHistory, panel) } };
    },
    NAVIGATE_BACK: (_event, scope) => {
      if (!canGoBack(scope.data.panelNavHistory)) return;
      const { history, entry } = goBack(scope.data.panelNavHistory)!;
      panelShown(scope, entry, true);
      return { data: { panelNavHistory: history, selectedPanel: entry } };
    },
    NAVIGATE_FORWARD: (_event, scope) => {
      if (!canGoForward(scope.data.panelNavHistory)) return;
      const { history, entry } = goForward(scope.data.panelNavHistory)!;
      panelShown(scope, entry, true);
      return { data: { panelNavHistory: history, selectedPanel: entry } };
    },
    NAVIGATE_PREV_PANEL: (_event, { data, raise }) =>
      raise({ type: 'SELECT_PANEL', panel: ALL_PANELS.at(ALL_PANELS.indexOf(data.selectedPanel) - 1)! }),
    NAVIGATE_NEXT_PANEL: (_event, { data, raise }) =>
      raise({ type: 'SELECT_PANEL', panel: ALL_PANELS[(ALL_PANELS.indexOf(data.selectedPanel) + 1) % ALL_PANELS.length] }),
    HOTKEY_PRESSED: (event, { data, raise }) => {
      // Without a tab the key that closes one is left to the window: a popout closes by it
      const hotkeys = data.tabs.active === undefined ? { ...data.hotkeys, closeTab: null } : data.hotkeys;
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
    FOCUS_SEARCH: (_event, { data, raise, tell, child }) => {
      const query = selectedText?.();
      if (query) tell(child('search'), { type: 'search.START', query });
      raise({ type: 'SELECT_PANEL', panel: 'search' });
      return { data: { searchFocusTrigger: data.searchFocusTrigger + 1 } };
    },
    SEARCH_IN_FOLDER: ({ folder }, { data, tell, child, raise }) => {
      tell(child('search'), { type: 'search.UPDATE_OPTIONS', options: { includePattern: patternOf(folder, data.baseDirectory) } });
      raise({ type: 'SELECT_PANEL', panel: 'search' });
    },

    // ── Quick open ────────────────────────────────────────────────────────────────────
    TOGGLE_QUICK_OPEN: (_event, { data, raise }) => raise({ type: data.isQuickOpenVisible ? 'HIDE_QUICK_OPEN' : 'SHOW_QUICK_OPEN' }),
    SHOW_QUICK_OPEN: (_event, { data, tell, child }) => {
      tell(child('explorer'), { type: 'explorer.QUICK_OPEN_SEARCH', baseDirectory: data.baseDirectory });
      return { data: { ...NO_QUICK_OPEN, isQuickOpenVisible: true, quickOpenLoading: true } };
    },
    HIDE_QUICK_OPEN: (_event, { tell, child }) => {
      tell(child('explorer'), { type: 'explorer.CANCEL_QUICK_OPEN_SEARCH' });
      return { data: NO_QUICK_OPEN };
    },
    UPDATE_QUICK_OPEN_QUERY: ({ query }) => ({ data: { quickOpenQuery: query, quickOpenSelectedIndex: 0 } }),
    SELECT_QUICK_OPEN_RESULT: ({ index }, { data }) => ({
      data: { quickOpenSelectedIndex: Math.max(0, Math.min(index, data.quickOpenResults.length - 1)) },
    }),
    OPEN_QUICK_OPEN_RESULT: ({ path }, { raise }) => {
      raise({ type: 'HIDE_QUICK_OPEN' });
      raise({ type: 'OPEN_FILE', path });
    },
  },
});

export default codeState;
