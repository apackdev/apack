/** Helpers for reading/writing `thread.context.codex`. */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { BlockResponse, MessageReferences } from '#features/threads/be/types.ts';
import type { CodexQuestion } from '#features/code/be/services/codex/types.ts';

export type ChatState = 'idle' | 'working' | 'paused' | 'error' | 'success';

export interface QueuedMessage {
  text: string;
  mode?: string;
  phase?: string;
  messageId?: string;
  references?: MessageReferences;
}

/** What a turn asked the user and waits to hear, on the message that asks it */
export type PendingRequest = {
  messageId: string;
  /** What it is about, in short: the command, the files, the questions' headers */
  summary: string;
} & (
  | /** To run a command or change files: the app server waits for the decision on its `requestId` */
    { kind: 'approval'; requestId: number }
  /** What it wants to know: the app server waits for the answers to its `requestId` */
  | { kind: 'questions'; requestId: number; questions: CodexQuestion[] }
  /** Whether to carry out the plan the turn ended with, which nothing waits for on the app server */
  | { kind: 'plan' }
);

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
  /** All it waits for the user on: the tools it runs side by side each ask for themselves */
  pendingRequests?: PendingRequest[];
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

// ─── What the thread waits for the user on ──────────────────────────────────

const pendingRequests = (services: Services, threadId: string) => getCodexState(services, threadId)?.pendingRequests ?? [];

/** What a message of the thread asks the user, while it still waits for the answer */
export function requestOn(services: Services, threadId: string, messageId: string): PendingRequest | undefined {
  return pendingRequests(services, threadId).find((request) => request.messageId === messageId);
}

export function keepRequest(services: Services, threadId: string, request: PendingRequest): void {
  persistCodexState(services, threadId, { pendingRequests: [...pendingRequests(services, threadId), request] });
}

/**
 * Takes a request off the thread: there is nothing left to answer on it. Its message holds the user's own answer from
 * when they gave it, and says `how` it ended where that was not in their words
 */
export function settleRequest(
  services: Services,
  threadId: string,
  { messageId, summary }: PendingRequest,
  how?: { ended: string; blockResponse: BlockResponse },
): void {
  const left = pendingRequests(services, threadId).filter((request) => request.messageId !== messageId);
  persistCodexState(services, threadId, { pendingRequests: left.length > 0 ? left : undefined });
  if (!how) return;
  services.chat.updateMessageState(messageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: how.blockResponse,
    asideText: `${how.ended} — ${summary}`,
  });
}

/** Takes back a request nobody waits for the answer to any more */
export function withdrawRequest(services: Services, threadId: string, request: PendingRequest): void {
  settleRequest(services, threadId, request, { ended: 'Cancelled', blockResponse: { cancelled: true } });
}

/** Takes back all the user is being asked on the thread */
export function withdrawRequests(services: Services, threadId: string): void {
  for (const request of pendingRequests(services, threadId)) withdrawRequest(services, threadId, request);
}

/** The turn goes on with the answer it had, unless it waits for another */
export function goOnWithTurn(services: Services, threadId: string): void {
  updateChatState(services, threadId as EntityId, pendingRequests(services, threadId).length > 0 ? 'paused' : 'working');
}

/** Allows a tool for the session without the user, and says so on the message that asks */
export function allowForSession(services: Services, threadId: string, request: Extract<PendingRequest, { kind: 'approval' }>): void {
  try {
    services.codex.respondToApproval(request.requestId, 'acceptForSession');
  } catch {
    // The app server is gone, and what it asked with it
    withdrawRequest(services, threadId, request);
    return;
  }
  settleRequest(services, threadId, request, {
    ended: '✓ Approved',
    blockResponse: { approved: true, decision: 'acceptForSession' },
  });
}

/** Allows every tool waiting to be allowed, for a thread whose requests are reviewed for the user from now on */
export function allowPendingTools(services: Services, threadId: string): void {
  const tools = pendingRequests(services, threadId).filter((request) => request.kind === 'approval');
  if (tools.length === 0) return;
  for (const request of tools) allowForSession(services, threadId, request);
  goOnWithTurn(services, threadId);
}

// ─── Ending a turn ──────────────────────────────────────────────────────────

/** Answers a tool the app server asks about with no, as the turn it is of is being stopped */
export function refuseTool(services: Services, requestId: number): void {
  try {
    services.codex.respondToApproval(requestId, 'cancel');
  } catch {
    /* the app server is gone, and what it asked with it */
  }
}

/**
 * Stop the thread's turn for the user, leaving it the thread, and its stream consumer, until turn/completed arrives: two
 * turns are never under way in one Codex thread, and what the turn changed is read before another can change more. One
 * still being started has no id to interrupt it by, and is stopped as it starts. False when the thread has no turn.
 * Shared by pause-turn, deny-tool and the message that replaces a turn waiting for an answer.
 */
export function requestTurnInterrupt(services: Services, threadId: string): boolean {
  const prior = getCodexState(services, threadId);
  if (!prior || !services.codex.hasTurn(threadId)) return false;

  for (const request of prior.pendingRequests ?? []) {
    // Questions are dropped with the turn that asks them, where an answer with nothing in it would have it go on
    if (request.kind === 'approval') refuseTool(services, request.requestId);
  }
  withdrawRequests(services, threadId);
  // It has already ended, where this is refused
  if (prior.threadId && prior.turnId) services.codex.interruptTurn(prior.threadId, prior.turnId).catch(() => {});
  cancelQueuedMessage(services, threadId);
  persistCodexState(services, threadId, { chatState: 'idle', stopRequested: true });
  return true;
}

/**
 * End the thread's turn, starting or running, and give its thread back at once, with what it changed left unread:
 * unregisters its consumer, takes back what the user is being asked, and clears all mid-turn flags.
 */
export function killTurn(services: Services, threadId: string): void {
  const codexThreadId = getCodexState(services, threadId)?.threadId;

  // **Before the unregister**, which releases the consumer: its release runs the consumer's own finalise, which
  // completes the turn and starts the queued message if the thread is still its own. Ended first, it finalises its
  // writers and nothing else. Ending it interrupts the turn on the app server
  services.codex.endTurn(threadId);

  cancelQueuedMessage(services, threadId);
  withdrawRequests(services, threadId);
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
