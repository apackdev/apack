/** A turn that failed: what its message says of it, and whether its session can be gone on with */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { createStreamWriter } from './stream-writer.ts';
import { extractStaleSessionId, markSessionBroken, updateChatState } from './thread-context.ts';

/**
 * Finalize a session error: detect stale sessions, display warning, and mark
 * the session broken. Shared by the success-path error-result handler and the
 * catch-path error handler. A session the turn had reached (`sessionReached`)
 * is not broken by a process that died in it: the next turn resumes it.
 */
export function finalizeSessionError(
  services: Services,
  threadId: EntityId,
  writer: ReturnType<typeof createStreamWriter>,
  errorText: string,
  prefix?: string,
  context?: { isRevert?: boolean; sessionReached?: boolean },
): void {
  const staleId = extractStaleSessionId(errorText);
  // Distinguish "message UUID not found" (e.g. reverting past a compaction
  // point) from "session file deleted" — the user-facing message should be
  // specific so they understand what happened.
  const isUuidNotFound = /No message found with message\.uuid/i.test(errorText);
  let warning: string;
  if (staleId && context?.isRevert && isUuidNotFound) {
    warning =
      '⚠️ Could not revert — the revert point no longer exists in the current session (likely due to compaction). Your conversation history is preserved. Your next message will start a fresh session.';
  } else if (staleId && context?.isRevert) {
    warning =
      '⚠️ Could not revert — the session file was deleted or moved. Your conversation history is preserved but the CLI session cannot be resumed. Your next message will start a fresh session.';
  } else if (staleId) {
    warning =
      '⚠️ Session expired — the conversation file was deleted or is invalid. Your next message will start a fresh session in the same project directory. Previous messages are still visible for reference.';
  } else {
    warning = `⚠️ ${errorText}`;
  }
  writer.finalize(prefix ? `${prefix}\n\n${warning}`.trim() : warning);
  if (!staleId && context?.sessionReached) updateChatState(services, threadId, 'error');
  else markSessionBroken(services, threadId, staleId ? `Session ${staleId} not found` : errorText);
}
