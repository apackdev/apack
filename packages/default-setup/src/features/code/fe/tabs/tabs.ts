// The open tabs of the Code surface: which kinds there are, what each is called, and which are stored. What a tab holds,
// its text or its change, is in a state of its own, which runs for as long as the tab is open (`file.ts`, `diff.ts`,
// `script.ts`). Whether a file is an image or a video follows from what it was read as, and is no kind of tab.
import type { Read } from '@apackdev/state';
import { randomId } from '@apackdev/sdk/utils/pure';
import type { OpenTab, Tabs } from '@apackdev/ui/tabs';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import type { PullRequestFile } from './diff.ts';
import type { TextMarks } from './edited-text.ts';

export type CodeTab = OpenTab
  & Partial<TextMarks>
  & (
    | { kind: 'file'; path: string; /** Edited as rich text, where it is short enough */ isRichText?: boolean }
    /** A file that git says was deleted */
    | { kind: 'deleted'; path: string }
    /** A change of a file in the working tree or the index, which git names from the top of the checkout `folder` is in */
    | { kind: 'diff'; folder: string; path: string; isStaged: boolean }
    /** A file's change in a pull request */
    | ({ kind: 'pull-request' } & PullRequestFile)
    /** Its id is the terminal's */
    | { kind: 'terminal'; name: string }
    /** The code of an action or a prompt, whose id is the tab's */
    | { kind: 'script'; of: 'action' | 'prompt'; name: string }
  );

export type TabOf<Kind extends CodeTab['kind']> = Extract<CodeTab, { kind: Kind }>;

/** What a tab is called where it is spoken of: the last part of its file's path, or what its terminal or script is called */
export function nameOf(tab: Read<CodeTab>): string {
  if (tab.kind === 'terminal' || tab.kind === 'script') return tab.name;
  return tab.path.split(/[\\/]/).findLast(Boolean) ?? tab.path;
}

/** What the strip calls it, where a file and its two changes can stand side by side */
export const labelOf = (tab: Read<CodeTab>): string =>
  tab.kind === 'diff' ? `${nameOf(tab)} (${tab.isStaged ? 'staged' : 'unstaged'})` : nameOf(tab);

/** An id of what a tab shows, so that it is opened in one tab. A state is started by it, whose name holds no slash */
const idOf = (kind: CodeTab['kind'], ...parts: (string | number | undefined)[]): string =>
  [kind, ...parts.map((part) => String(part ?? '').replace(/[%:/]/g, (sign) => encodeURIComponent(sign)))].join(':');

/** Its id stays with the tab as its file moves, so it is none of the path's */
export const fileTab = (path: string): TabOf<'file'> => ({ kind: 'file', id: `file:${randomId()}`, path });

export const deletedTab = (folder: string, path: string): TabOf<'deleted'> => ({
  kind: 'deleted',
  id: idOf('deleted', folder, path),
  path,
});

export const diffTab = (folder: string, path: string, isStaged: boolean): TabOf<'diff'> => ({
  kind: 'diff',
  id: idOf('diff', folder, path, isStaged ? 'staged' : 'unstaged'),
  folder,
  path,
  isStaged,
});

export const pullRequestTab = (of: PullRequestFile): TabOf<'pull-request'> => ({
  kind: 'pull-request',
  id: idOf('pull-request', of.folder, of.path, of.baseBranch, of.headBranch, of.prNumber),
  ...of,
});

export const terminalTab = ({ id, customTitle, title }: Read<TerminalInfo>): TabOf<'terminal'> => ({
  kind: 'terminal',
  id,
  name: customTitle || title,
});

/** What it is called is known once it was read */
export const scriptTab = (of: 'action' | 'prompt', id: string): TabOf<'script'> => ({
  kind: 'script',
  id,
  of,
  name: of === 'action' ? 'Action' : 'Prompt',
});

/** Every tab there is and every one that can be opened again */
export const allTabs = ({ tabs, closed }: Read<Tabs<CodeTab>>): Read<CodeTab>[] => [...tabs, ...closed.map(({ tab }) => tab)];

/** The tabs of files among them */
export const fileTabs = (tabs: Read<Tabs<CodeTab>>): Read<TabOf<'file'>>[] => allTabs(tabs).filter((tab) => tab.kind === 'file');

/**
 * What of the tabs is stored: files, terminals and scripts, which are there again the next time. A change is one of what
 * a repository was at, and what is typed is gone with the window
 */
export function storedTabs(tabs: Read<Tabs<CodeTab>>): Tabs<CodeTab> {
  const isStored = ({ kind }: Read<CodeTab>) => kind === 'file' || kind === 'terminal' || kind === 'script';
  const stored = tabs.tabs.filter(isStored).map(({ isUnsaved: _isUnsaved, isBehind: _isBehind, ...tab }) => tab as CodeTab);
  return { ...tabs, tabs: stored, closed: [] };
}

/** Whether a stored row is a tab of these */
export function isStoredTab(row: OpenTab): row is CodeTab {
  const { kind, path, name, of } = row as OpenTab & Partial<Record<'kind' | 'path' | 'name' | 'of', unknown>>;
  if (kind === 'file') return typeof path === 'string';
  if (typeof name !== 'string') return false;
  return kind === 'terminal' || (kind === 'script' && (of === 'action' || of === 'prompt'));
}

/** The terminal the panel shows: the one chosen for it while that runs in no tab, and else the first that is in none */
export function panelTerminalOf(
  terminals: readonly Read<Pick<TerminalInfo, 'id'>>[],
  { tabs }: Read<Tabs<CodeTab>>,
  chosen: string | undefined,
): string | undefined {
  const free: string[] = terminals.filter(({ id }) => !tabs.some((tab) => tab.id === id)).map(({ id }) => id);
  return chosen !== undefined && free.includes(chosen) ? chosen : free[0];
}
