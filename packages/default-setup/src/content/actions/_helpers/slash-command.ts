/** What the chat and a slash command's action hand each other */

import type { EntityId } from '../../../replaced/services.ts';
import type { BlockConfig } from '#features/threads/be/types.ts';

/** What the action is run with: the command's full name (`cc-resume`), what was typed after it, and its thread */
export interface CommandParams {
  command: string;
  text?: string;
  threadId?: EntityId;
  /** The project folder a thread that has not run yet was opened on */
  cwdOverride?: string;
}

/** What the command says back. The action posts it to the thread, unless the command already has (`skipMessage`) */
export interface CommandReply {
  text: string;
  data?: unknown;
  blocks?: BlockConfig[];
  skipMessage?: boolean;
}

/** What was typed after the command, split at its spaces */
export function commandArgs(text: string | undefined): string[] {
  return text?.trim() ? text.trim().split(/\s+/) : [];
}
