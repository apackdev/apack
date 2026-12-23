// What other features tell the code surface: the news of what it shows, which panel to show, and a job for one of its
// children, each named for the child that takes it.
//
// Beside the contract rather than in it, which may name no other feature's types itself; codegen follows it here.
import type { EARS } from '#generated/ears.ts';
import type { SourceControlNews } from '#features/sourceControl/be/types.ts';
import type { TerminalNews } from '#features/terminal/be/types.ts';

export type PanelType = 'explorer' | 'search' | 'commit' | 'pr' | 'actions' | 'prompts';

/** What the flow that writes a commit message tells the window that asked for one: that it has begun, and what it made, or why it made nothing */
type MessageGenerationNews =
  | { type: 'commit.MESSAGE_GENERATION'; status: 'generating' }
  | { type: 'commit.MESSAGE_GENERATION'; status: 'generated' | 'failed'; data: { message: string } };

export type CodeInboxEvent =
  | SourceControlNews
  | MessageGenerationNews
  | TerminalNews
  | { type: 'SELECT_PANEL'; panel: PanelType }
  /**
   * Open a terminal. Every field is optional because the surface's own senders pass `cwd` alone, and
   * `target` is the literal the child acts on rather than any string: it routes `'tab'` to a tab and
   * anything absent to the panel.
   */
  | { type: 'terminal.CREATE'; title?: string; cwd?: string; target?: 'tab'; command?: string }
  | { type: 'explorer.SET_BASE_DIRECTORY'; path: string }
  /** Open the file at a path on the disk, whether or not it is in the folder that is open */
  | { type: 'explorer.OPEN_FILE'; path: string }
  | { type: 'codeActions.OPEN_ACTION'; actionId: EARS.EntityId }
  | { type: 'codePrompts.OPEN_PROMPT'; promptId: EARS.EntityId };
