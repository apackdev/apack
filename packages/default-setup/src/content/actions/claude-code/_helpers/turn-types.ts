import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import type { TurnStart } from '../../_helpers/turn-changes.ts';
import type { createStreamWriter } from './stream-writer.ts';
import type { createToolActivityWriter } from './tool-activity-writer.ts';
import type { createThinkingWriter } from './thinking-writer.ts';

/** What a turn was started with, and the folder it goes on in where the CLI makes it a worktree (`session-events.ts`) */
export interface TurnContext {
  services: Services;
  threadId: EntityId;
  /** The turn's hold on its thread, which ends with it */
  claim: TurnClaim;
  /** The copy of the turn's folder taken as it started, which what it changed is read against */
  turnStart?: TurnStart;
  /** Original user message text — passed to cc.stream.completed for diff title. */
  text: string;
  phase?: string;
  /** The app's user message entity ID — used to store the CLI's user message UUID. */
  userMessageId?: string;
  /** The folder the session runs in, which the CLI looks for the session under */
  sessionCwd?: string;
  // ── Resume diagnostics (for error logging) ──
  resumeSessionId?: string;
  /** True when forkFrom or revertTo was set on this turn. */
  isFork?: boolean;
  /** The --resume-session-at value when reverting. */
  revertCliUuid?: string;
  /** The --resume-session-at value when forking. */
  forkCliUuid?: string;
  /** Whether this turn was invoked with --worktree. */
  useWorktree?: boolean;
}

/** One message of a turn, and what writes to it */
export interface MessageWriters {
  messageId: EntityId;
  writer: ReturnType<typeof createStreamWriter>;
  toolActivity: ReturnType<typeof createToolActivityWriter>;
  thinking: ReturnType<typeof createThinkingWriter>;
}
