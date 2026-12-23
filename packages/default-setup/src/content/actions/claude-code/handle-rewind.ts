/**
 * CC: Handle Rewind — "Revert and rewind code" variant of revert.
 *
 * Triggered by the `thread.revert` brain event with `kind: 'rewind'`.
 * Does everything `CC: Handle Revert` does, and additionally spawns a
 * one-shot `claude --resume <sessionId> --rewind-files <userCliUuid>`
 * to restore files on disk to their state at the reverted user message.
 *
 * Shares `CC: Handle Revert`'s set-up (`_helpers/revert.ts`), and holds the
 * thread until the files are restored as well: a message sent meanwhile would
 * start a turn on files that are being changed under it.
 *
 * If the frontend didn't supply `userCliUuid` (pre-existing threads where
 * the stream-consumer never wrote `msg.context.cliUuid`), we lazily
 * backfill from Claude's own session JSONL transcript before bailing.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { getClaudeState } from './_helpers/thread-context.ts';
import { backfillUserCliUuids } from './_helpers/jsonl-backfill.ts';
import { truncateSession, withThreadHeld } from './_helpers/revert.ts';

/** What a `--rewind-files` run that restored files is observed to print. One that found no session exits with 0 as well
 * and prints nothing, so only this says that files were restored. */
const REWIND_SUCCESS_MARKER = 'Files rewound to state at message';

export const meta: ActionMeta = {
  label: 'CC: Handle Rewind',
  description: 'Revert plus restoring files to their state at the reverted message via `claude --rewind-files`.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    messageId: { type: 'string', description: 'Message ID being reverted to', required: true },
    userCliUuid: { type: 'string', description: 'CLI UUID of the reverted user message', required: false },
  },
};

/**
 * Classify a `--rewind-files` failure message into a user-facing aside
 * and flag whether it represents an infrastructural health issue (our
 * env-var fix not being honored by the installed Claude CLI).
 */
function classifyRewindFailure(raw: string | undefined): { text: string; isHealthIssue: boolean } {
  const detail = (raw ?? '').toLowerCase();
  if (/file rewinding is not enabled/.test(detail)) {
    return {
      text: '⚠️ Claude CLI reports file rewinding is disabled. The `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING` env var may not be recognized by your installed Claude version.',
      isHealthIssue: true,
    };
  }
  if (/no file history|file history not found|no snapshot/.test(detail)) {
    return {
      text: '⚠️ This thread predates file-history support — start a fresh thread and file rewind will work on future turns.',
      isHealthIssue: false,
    };
  }
  if (/did not restore any files|session not found at the spawn cwd/.test(detail)) {
    return {
      text: "⚠️ Rewind ran but the Claude CLI couldn't find the session's file-history on disk. The session was likely recorded in a different cwd (e.g. a worktree) than we're invoking rewind from. Check the server logs.",
      isHealthIssue: false,
    };
  }
  return {
    text: `⚠️ Could not restore files — ${raw ?? 'rewind call failed'}.`,
    isHealthIssue: false,
  };
}

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId, userCliUuid } = params as {
    threadId: string;
    messageId: string;
    userCliUuid?: string;
  };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  return withThreadHeld(services, threadId, () => rewind(services, threadId, messageId, userCliUuid));
}

/** Cuts the session, then restores the files, on a thread that is held; a restore that failed is said on the thread */
async function rewind(services: Services, threadId: string, messageId: string, userCliUuid: string | undefined) {
  const log = services.logger;

  // Read sessionId BEFORE the common setup, which may clear it
  // (no-prior-assistant case), but the one-shot `--rewind-files` still needs the original
  // sessionId to find the JSONL transcript.
  const priorState = getClaudeState(services, threadId);
  const sessionId = priorState?.sessionId;

  // Common setup (find cliUuid, persist revertTo, idle state).
  await truncateSession(services, threadId, messageId);

  // Nothing more to do without a session.
  if (!sessionId) {
    log.info('rewind skipped — no active Claude session', { threadId, messageId });
    return { success: false, reason: 'no active session', filesRestored: false };
  }

  // Lazy recovery if the frontend didn't pass userCliUuid. Backfill is
  // cheap (writes 0 when everything already has cliUuid), then ALWAYS
  // re-read the pivot from the DB — the FE can be stale even when the DB
  // is correct (e.g. an FE state-handler that doesn't mirror `context`
  // updates), so we can't gate the re-read on "backfill did something".
  if (!userCliUuid) {
    await backfillUserCliUuids(services, threadId as EntityId);
    const msg = services.repository.chatQueries.messageById(messageId as EntityId);
    const recovered = msg?.context?.cliUuid;
    if (typeof recovered === 'string' && recovered.length > 0) {
      userCliUuid = recovered;
      log.debug('rewind: recovered userCliUuid from DB', { threadId, messageId });
    }
  }

  if (!userCliUuid) {
    log.warn('no CLI UUID on reverted user message — cannot restore files', { messageId });
    services.chat.sendBlockMessage({
      threadId: threadId as EntityId,
      text: '⚠️ Could not restore files — no CLI UUID on the reverted user message.',
      blocks: [],
      forkable: false,
    });
    return { success: false, reason: 'no userCliUuid', filesRestored: false };
  }

  // One-shot rewind. exec() keeps this light — query() would spin up
  // full pump/event-queue plumbing for a CLI that exits immediately.
  //
  // Pass the session's recorded cwd: sessions are kept per project folder,
  // and a run in another folder than the session's (the repository's, for a
  // session of one of its worktrees) is observed to exit with 0, print
  // nothing and restore nothing. The cwd on the thread's context is the one
  // the CLI reported in the `system/init` event of the first turn, whether or
  // not the thread uses a worktree.
  const sessionCwd = getClaudeState(services, threadId as string)?.cwd;
  log.debug('restoring files via --rewind-files', { threadId, userCliUuid, cwd: sessionCwd ?? '(default)' });
  let filesRestored = false;
  let failureDetail: string | undefined;
  try {
    const result = await services.cli.claudeCode.exec(
      ['--resume', sessionId, '--rewind-files', userCliUuid],
      sessionCwd ? { cwd: sessionCwd } : undefined,
    );

    // A run that exits with 0 without the marker restored nothing (see
    // `REWIND_SUCCESS_MARKER`), and is told as that: a failure writes to
    // stderr and exits non-zero.
    if (result.exitCode === 0 && result.stdout.includes(REWIND_SUCCESS_MARKER)) {
      filesRestored = true;
      log.debug('files restored successfully', { stdout: result.stdout.trim() });
    } else if (result.exitCode === 0) {
      failureDetail =
        'Claude CLI exited cleanly but did not restore any files — session not found at the spawn cwd, or no file-history snapshots were recorded for this turn.';
      log.warn('rewind silent no-op', {
        threadId,
        sessionId,
        cwd: sessionCwd ?? '(default resolveCwd)',
        stdout: result.stdout,
        stderr: result.stderr,
      });
    } else {
      failureDetail = (result.stderr || '').trim() || `exit ${result.exitCode}`;
      log.warn('file restore exited with non-zero', { exitCode: result.exitCode, stderr: result.stderr });
    }
  } catch (rewindErr) {
    failureDetail = (rewindErr as Error)?.message || 'unknown error';
    log.warn('file restore failed', { message: failureDetail });
  }

  if (!filesRestored) {
    // Classify the failure so the aside gives actionable information
    // rather than raw CLI stderr.
    const { text, isHealthIssue } = classifyRewindFailure(failureDetail);
    if (isHealthIssue) {
      // Loud signal for maintainers: our env-var fix should prevent the
      // "not enabled" error. Seeing it means Claude renamed the flag or
      // the installed version predates SDK file checkpointing — worth
      // surfacing in server logs at error level.
      log.error('Claude CLI does not recognize CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING — possible rename in installed Claude version', {
        threadId,
        stderr: failureDetail,
      });
    }
    services.chat.sendBlockMessage({
      threadId: threadId as EntityId,
      text,
      blocks: [],
      forkable: false,
    });
  }

  return { success: true, filesRestored };
}
