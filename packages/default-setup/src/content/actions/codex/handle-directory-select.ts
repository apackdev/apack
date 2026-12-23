/** CDX: Handle Directory Select — saves chosen directory and retries the blocked chat query. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '../../../replaced/services.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { persistCodexState, type CodexThreadState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Directory Select',
  description: 'Saves the selected project directory and retries the blocked Codex query.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    response: { type: 'any', required: true },
    pendingDirectorySelect: { type: 'object', required: true },
  },
};

export async function action(
  params: {
    threadId: EntityId;
    response: BlockResponse | undefined;
    pendingDirectorySelect: NonNullable<CodexThreadState['pendingDirectorySelect']>;
  },
  services: Services,
) {
  const { threadId, response, pendingDirectorySelect } = params;
  const selectedDir = pickedFolder(response);

  if (!selectedDir) return { success: false, error: 'No directory selected' };

  services.settings.set({ kind: 'feature', featureRef: 'default-setup/code' }, ['defaultBaseDirectory'], selectedDir);
  persistCodexState(services, threadId, { pendingDirectorySelect: undefined });
  services.chat.updateMessageState(pendingDirectorySelect.pickerMessageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: response,
  });

  await services.action.executeIfFound('Codex Chat', {
    threadId,
    text: pendingDirectorySelect.text,
    mode: pendingDirectorySelect.mode || 'codex',
    phase: pendingDirectorySelect.phase,
    model: pendingDirectorySelect.model,
    messageId: pendingDirectorySelect.messageId,
    references: pendingDirectorySelect.references,
    cwdOverride: selectedDir,
  });

  return { success: true, directory: selectedDir };
}

/** The folder the picker answered with: on its own, or beside the toggles it was shown with */
function pickedFolder(response: BlockResponse | undefined): string | undefined {
  const picked = response && typeof response === 'object' && 'path' in response ? response.path : response;
  if (typeof picked === 'string') return picked;
  return Array.isArray(picked) ? picked[0] : undefined;
}
