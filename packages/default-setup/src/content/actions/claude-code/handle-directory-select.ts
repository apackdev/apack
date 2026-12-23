/**
 * CC: Handle Directory Select — processes the user's directory-picker
 * response, saves the chosen directory to settings, and retries the
 * original chat query that was blocked by the missing CWD.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { persistClaudeState, setProjectDirectory, updateClaudeState, type ClaudeCodeThreadState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Handle Directory Select',
  description: 'Saves the user-selected project directory and retries the blocked chat query.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    response: { type: 'any', description: 'File-picker response ({ path, toggles })', required: true },
    pendingDirectorySelect: { type: 'object', description: 'Stored original message params', required: true },
  },
};

interface DirectorySelectParams {
  threadId: EntityId;
  /** The picker's answer. It always carries toggles, so the chat wraps the folder picked with what they were left at */
  response: Extract<BlockResponse, { path: unknown }> | undefined;
  pendingDirectorySelect: NonNullable<ClaudeCodeThreadState['pendingDirectorySelect']>;
}

export async function action(params: DirectorySelectParams, services: Services) {
  const { threadId, response, pendingDirectorySelect } = params;

  const selectedDir = typeof response?.path === 'string' ? response.path : response?.path?.[0];
  const useWorktree = response?.toggles?.worktree ?? false;

  if (!selectedDir) {
    return { success: false, error: 'No directory selected' };
  }

  // Save the selected directory as the default base directory.
  setProjectDirectory(services, selectedDir);

  // Persist worktree preference on the session artifact so chat.ts reads it.
  if (useWorktree) {
    updateClaudeState(services, threadId, { useWorktree: true });
  }

  // Clear pending state.
  persistClaudeState(services, threadId, { pendingDirectorySelect: undefined });

  // Mark the picker message as responded (store full response for toggle display).
  services.chat.updateMessageState(pendingDirectorySelect.pickerMessageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: response,
  });

  // Re-invoke the chat action with the original params.
  await services.action.executeIfFound('Claude Code Chat', {
    threadId,
    text: pendingDirectorySelect.text,
    mode: pendingDirectorySelect.mode,
    phase: pendingDirectorySelect.phase,
    model: pendingDirectorySelect.model,
    allowedTools: pendingDirectorySelect.allowedTools,
    disallowedTools: pendingDirectorySelect.disallowedTools,
    systemPrompt: pendingDirectorySelect.systemPrompt,
    messageId: pendingDirectorySelect.messageId,
    references: pendingDirectorySelect.references,
    cwdOverride: selectedDir,
  });

  return { success: true, directory: selectedDir };
}
