/** Turning a thread back to an earlier message: the thread held while that is done, and the CLI session cut to match */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import { getClaudeState, killTurn, persistClaudeState, updateChatState } from './thread-context.ts';
import { giveThreadBack } from './queued-message.ts';

/**
 * Ends the thread's turn and does `work` with the thread held as a turn holds it: a message sent meanwhile waits, and is
 * started once the work is over, on the conversation as the work left it
 */
export async function withThreadHeld<T>(services: Services, threadId: string, work: () => Promise<T>): Promise<T> {
  killTurn(services, threadId);
  // Ending the turn freed the thread, and nothing has run since
  const claim = services.cli.claudeCode.claimTurn(threadId);
  try {
    return await work();
  } finally {
    if (claim) await giveThreadBack(services, claim);
  }
}

/**
 * Sets the thread up so that its next turn resumes the session from the last reply still on it. The threads system has
 * already soft-deleted the target message and everything after it. Answers with that reply's CLI UUID; without one
 * (reverting to the first message, or a reply from before the session was compacted) the next turn starts a session.
 */
export async function truncateSession(services: Services, threadId: string, messageId: string): Promise<string | undefined> {
  const log = services.logger;
  const state = getClaudeState(services, threadId);

  log.debug('[revert] state BEFORE revert', {
    threadId,
    messageId,
    sessionId: state?.sessionId ?? 'NONE',
    hasForkFrom: !!state?.forkFrom,
    hasRevertTo: !!state?.revertTo,
  });

  let cliUuid: string | undefined;
  if (state?.sessionId) {
    const threadData = services.repository.chatQueries.threadData(threadId as EntityId);
    const messages = (threadData?.messages ?? []) as Array<{
      id?: string;
      sender?: string;
      context?: Record<string, unknown>;
    }>;
    const lastAssistant = messages.findLast((m) => m.sender === 'assistant' && m.context?.cliUuid);
    cliUuid = lastAssistant?.context?.cliUuid as string | undefined;

    // Validate the cliUuid exists in the current session's JSONL.
    // After compaction the sessionId changes but existing messages retain
    // cliUuids from the old session. Passing a stale UUID to
    // --resume-session-at would trigger a confusing "session file deleted"
    // error. Check the transcript and fall back to a fresh session if the
    // UUID doesn't exist in the current session.
    if (cliUuid) {
      let uuidValid = false;
      try {
        const transcript = (await services.cli.claudeCode.viewSession(state.sessionId, { cwd: state.cwd })) as Array<
          Record<string, unknown>
        >;
        uuidValid = transcript.some((e) => e.type === 'assistant' && e.uuid === cliUuid);
      } catch (err) {
        log.warn('[revert] could not validate cliUuid against session JSONL', {
          threadId,
          sessionId: state.sessionId,
          cliUuid,
          err: (err as Error)?.message,
        });
        // Validation failed — treat as invalid to avoid a worse error later.
      }
      if (!uuidValid) {
        log.info('[revert] cliUuid not found in current session (likely post-compaction) — starting fresh', {
          threadId,
          cliUuid,
          sessionId: state.sessionId,
        });
        cliUuid = undefined;
      }
    }
  }

  persistClaudeState(
    services,
    threadId,
    cliUuid
      ? { revertTo: { cliUuid }, forkFrom: undefined }
      : {
          // Clear sessionId and any stale one-shot flags so the next turn starts fresh.
          sessionId: undefined,
          forkFrom: undefined,
          revertTo: undefined,
        },
  );

  // Flip the session artifact to idle.
  updateChatState(services, threadId as EntityId, 'idle');

  log.debug('[revert] state AFTER revert', {
    threadId,
    messageId,
    cliUuid: cliUuid ?? 'NONE (will start fresh)',
    sessionIdPreserved: !!cliUuid,
  });

  return cliUuid;
}
