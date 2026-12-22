/** Helpers for reading/writing `thread.context.codex`. */

import type { Services, EntityId } from '#generated/services.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';

export type ChatState = 'idle' | 'working' | 'paused' | 'error' | 'success';

export interface QueuedMessage {
  text: string;
  mode?: string;
  phase?: string;
  messageId?: string;
  references?: MessageReferences;
}

export interface PendingApproval {
  /** JSON-RPC request ID from the app-server — needed for respondToApproval. */
  requestId: number;
  /** The approval method (item/commandExecution/requestApproval or item/fileChange/requestApproval). */
  method: string;
  /** The messageId of the approval block shown to the user. */
  approvalMessageId: string;
  /** Human-readable summary (command line or file path). */
  summary?: string;
  /** Reason from the server. */
  reason?: string;
}

export interface CodexThreadState {
  /** Codex app-server thread ID — for resume. */
  threadId?: string;
  /** Active turn ID — for interrupt. */
  turnId?: string;
  /** The user stopped the turn, which has the thread until the app server says it is over: it ends as stopped, not as failed */
  stopRequested?: boolean;
  lastTurnAt?: number;
  cwd?: string;
  model?: string;
  /** The collaboration mode the app server's thread was last put in, which it stays in until it is given another */
  collaborationMode?: 'plan' | 'default';
  approvalMode?: 'user' | 'auto_review';
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
  networkAccess?: boolean;
  webSearch?: 'live' | 'cached' | 'disabled';
  startedAt?: number;
  turns?: number;
  totalTokens?: { input: number; output: number; reasoning?: number };
  chatState?: ChatState;
  toolCallCount?: number;
  recentTools?: Array<{ name: string; summary: string; at: number }>;
  sessionError?: string;
  /** Set by backend forkThread; cleared by CDX: Handle Fork after state is ready. */
  forkPending?: boolean;
  queuedMessage?: QueuedMessage;
  pendingApproval?: PendingApproval;
  pendingDirectorySelect?: {
    pickerMessageId: string;
    text: string;
    mode?: string;
    phase?: string;
    model?: string;
    messageId?: string;
    references?: MessageReferences;
  };
  additionalDirs?: string[];
  forceDirectoryPicker?: boolean;
  goal?: {
    objective: string;
    status: 'active' | 'paused' | 'blocked' | 'usage_limited' | 'budget_limited' | 'complete';
    tokenBudget?: number;
    tokensUsed?: number;
    objectiveEdited?: boolean;
    continuationTurns?: number;
  };
}

const CODEX_TAG = 'codex';

export function getCodexState(services: Services, threadId: string): CodexThreadState | undefined {
  const thread = services.repository.threadQueries.byId(threadId as EntityId);
  return thread?.context?.codex as CodexThreadState | undefined;
}

export function persistCodexState(services: Services, threadId: string, state: CodexThreadState): void {
  const thread = services.repository.threadQueries.byId(threadId as EntityId);
  if (!thread) return;

  const existing = (thread.context?.codex ?? {}) as CodexThreadState;
  const nextContext = { ...thread.context, codex: { ...existing, ...state } };

  const existingTags = thread.tags ?? [];
  const tagAdded = !existingTags.includes(CODEX_TAG);
  const nextTags = tagAdded ? [...existingTags, CODEX_TAG] : existingTags;

  services.repository.threadCommands.update(threadId as EntityId, { context: nextContext, tags: nextTags });
}

export function updateCodexState(
  services: Services,
  threadId: EntityId,
  patch: Partial<CodexThreadState> | ((prev: CodexThreadState) => Partial<CodexThreadState>),
): boolean {
  const state = getCodexState(services, threadId as string);
  if (!state) return false;
  persistCodexState(services, threadId as string, typeof patch === 'function' ? patch(state) : patch);
  return true;
}

export function ensureSessionMarker(services: Services, threadId: EntityId): EntityId {
  return services.artifact.findOrCreateByType(threadId, 'codex-session', { title: 'Codex session', content: {}, color: 'blue' }).artifactId;
}

export function updateChatState(services: Services, threadId: EntityId, chatState: ChatState): void {
  persistCodexState(services, threadId as string, { chatState });
  services.threads.updateChatState(threadId, chatState);
}

export function enqueueMessage(services: Services, threadId: string, msg: QueuedMessage): void {
  const prior = getCodexState(services, threadId);
  const prevMessageId = prior?.queuedMessage?.messageId;
  if (prevMessageId && prevMessageId !== msg.messageId) {
    services.chat.updateMessageState(prevMessageId as EntityId, { status: 'cancelled' });
  }
  persistCodexState(services, threadId, { queuedMessage: msg });
}

export function dequeueMessage(services: Services, threadId: string): QueuedMessage | undefined {
  const prior = getCodexState(services, threadId);
  const msg = prior?.queuedMessage;
  if (msg) persistCodexState(services, threadId, { queuedMessage: undefined });
  return msg;
}

/** Takes the message waiting for the thread's turn off it, and says on it that it won't be sent */
function cancelQueuedMessage(services: Services, threadId: string): void {
  const queued = dequeueMessage(services, threadId);
  if (queued?.messageId) {
    services.chat.updateMessageState(queued.messageId as EntityId, { status: 'cancelled' });
  }
}

/** Takes back what the user is being asked on the thread, if anything is: it has nothing left to answer */
export function withdrawApproval(services: Services, threadId: string): void {
  const pending = getCodexState(services, threadId)?.pendingApproval;
  if (!pending) return;
  persistCodexState(services, threadId, { pendingApproval: undefined });
  services.chat.updateMessageState(pending.approvalMessageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: { cancelled: true },
    asideText: `Cancelled — ${pending.summary || 'tool request'}`,
  });
}

/**
 * Stop the thread's turn for the user, leaving it the thread, and its stream consumer, until turn/completed arrives: two
 * turns are never under way in one Codex thread, and what the turn changed is read before another can change more. One
 * still being started has no id to interrupt it by, and is stopped as it starts. False when the thread has no turn.
 * Shared by pause-turn, deny-tool and the message that replaces a turn parked on an approval.
 */
export function requestTurnInterrupt(services: Services, threadId: string): boolean {
  const prior = getCodexState(services, threadId);
  if (!prior || !services.codex.hasTurn(threadId)) return false;

  if (prior.pendingApproval) {
    try {
      services.codex.respondToApproval(prior.pendingApproval.requestId, 'cancel');
    } catch {
      /* the app server is gone, and what it asked with it */
    }
    withdrawApproval(services, threadId);
  }
  // It has already ended, where this is refused
  if (prior.threadId && prior.turnId) services.codex.interruptTurn(prior.threadId, prior.turnId).catch(() => {});
  cancelQueuedMessage(services, threadId);
  persistCodexState(services, threadId, { chatState: 'idle', stopRequested: true });
  return true;
}

/**
 * End the thread's turn, starting or running, and give its thread back at once, with what it changed left unread:
 * unregisters its consumer, invalidates a pending approval block, and clears all mid-turn flags.
 */
export function killTurn(services: Services, threadId: string): void {
  const codexThreadId = getCodexState(services, threadId)?.threadId;

  // **Before the unregister**, which releases the consumer: its release runs the consumer's own finalise, which
  // completes the turn and starts the queued message if the thread is still its own. Ended first, it finalises its
  // writers and nothing else. Ending it interrupts the turn on the app server
  services.codex.endTurn(threadId);

  cancelQueuedMessage(services, threadId);
  withdrawApproval(services, threadId);
  persistCodexState(services, threadId, { turnId: undefined, stopRequested: undefined });

  // Unregister consumer so stale notifications don't route
  if (codexThreadId) {
    try {
      services.codex.unregisterConsumer(codexThreadId);
    } catch {
      /* ok */
    }
  }
}
