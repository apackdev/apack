/** What the CLI says of the session a turn runs in, kept on the thread so the next turn can go on with it */

import type { EntityId } from '../../../../replaced/services.ts';
import { startOfTurn } from '../../_helpers/turn-changes.ts';
import type { TurnContext } from './turn-types.ts';
import { persistClaudeState } from './thread-context.ts';

export type SessionEvents = ReturnType<typeof createSessionEvents>;

export function createSessionEvents(turn: TurnContext) {
  const { services, threadId, userMessageId, useWorktree } = turn;
  const log = services.logger;
  let reached = false;
  let promptKept = false;

  return {
    /** Whether the CLI said it has the session, so that a process that dies later leaves one to resume */
    get reached() {
      return reached;
    },

    /**
     * The first `system/init` line, which carries the session's id, model and folder. The CLI makes a session's worktree
     * as it starts, so this is the first the folder of a turn in a new one is known. It is copied here: the line comes
     * before the model is asked anything, so before the turn changes a file.
     */
    async started(line: { session_id?: string; model?: string; cwd?: string }): Promise<void> {
      if (useWorktree && line.cwd && line.cwd !== turn.sessionCwd) {
        turn.sessionCwd = line.cwd;
        turn.turnStart = await startOfTurn(services, line.cwd);
      }
      if (line.session_id) {
        reached = true;
        log.debug('[stream] persisting sessionId from system/init', { threadId, sessionId: line.session_id, cwd: line.cwd || 'NONE' });
        persistClaudeState(services, threadId, {
          sessionId: line.session_id,
          lastTurnAt: Date.now(),
          cwd: line.cwd || undefined,
          sessionWorktree: useWorktree ?? false,
        });
      }
      services.emitter.tell(
        { role: 'brain' },
        {
          type: 'TRIGGER_BRAIN_EVENT',
          eventType: 'cc.stream.started',
          payload: { threadId, sessionId: line.session_id || '', model: line.model || '', cwd: line.cwd || '' },
        },
      );
    },

    /**
     * A `user` line: the id the CLI kept the user's message under, which --rewind-files needs on a revert that restores
     * files. The CLI echoes the prompt first, with no id, and says it again once it is kept, with one. A message left
     * without one is given it at rewind time (`backfillUserCliUuids`, jsonl-backfill.ts).
     */
    promptSaid(line: { uuid?: string }) {
      if (promptKept) return;
      if (!userMessageId) {
        log.warn('user event without userMessageId — cliUuid tracking skipped', { threadId });
        promptKept = true;
      } else if (line.uuid) {
        services.chat.updateMessageState(userMessageId as EntityId, { context: { cliUuid: line.uuid } });
        promptKept = true;
      }
    },
  };
}
