// What other features tell the code surface: the news of what it shows, which panel to show, and a job for one of its
// children, each named for the child that takes it.
//
// Beside the contract rather than in it, which may name no other feature's types itself.
import type { IdOf } from '@apackdev/sdk/define';
import type { PullRequestNews } from '#features/pullRequests/be/types.ts';
import type { SourceControlNews } from '#features/sourceControl/be/types.ts';
import type { TerminalNews } from '#features/terminal/be/types.ts';

export type PanelType = 'explorer' | 'search' | 'commit' | 'pr' | 'actions' | 'prompts';

export type CodeInboxEvent =
  | SourceControlNews
  | PullRequestNews
  | TerminalNews
  | { type: 'SELECT_PANEL'; panel: PanelType }
  /**
   * Open a terminal. Every field is optional because the surface's own senders pass `cwd` alone, and
   * `target` is the literal the child acts on rather than any string: it routes `'tab'` to a tab and
   * anything absent to the panel.
   */
  | { type: 'terminal.CREATE'; title?: string; cwd?: string; target?: 'tab'; command?: string }
  /** Show a terminal: its tab, or the panel where it has none */
  | { type: 'SHOW_TERMINAL'; terminalId: string }
  | { type: 'explorer.SET_BASE_DIRECTORY'; path: string }
  /** Open the file at a path on the disk, whether or not it is in the folder that is open */
  | { type: 'explorer.OPEN_FILE'; path: string }
  | { type: 'codeActions.OPEN_ACTION'; actionId: IdOf }
  | { type: 'codePrompts.OPEN_PROMPT'; promptId: IdOf };
