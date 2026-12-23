/**
 * Type definitions for the Codex app-server integration.
 *
 * The app-server uses JSON-RPC 2.0 (jsonrpc field omitted on wire)
 * over JSONL on stdin/stdout. Three message types on the wire:
 * 1. Responses to our requests (id, result/error, no method)
 * 2. Server-initiated requests (id AND method) — approvals and questions
 * 3. Notifications (method, no id) — streaming events
 */

// ─── Service status ─────────────────────────────────────────────────────────

export type ServerStatus = 'stopped' | 'starting' | 'ready' | 'error';

// ─── Approval ───────────────────────────────────────────────────────────────

export type ApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel';

// ─── Thread/Turn params ─────────────────────────────────────────────────────

export interface ThreadStartParams {
  cwd?: string;
  model?: string;
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
  approvalsReviewer?: 'user' | 'auto_review';
}

/** What the app server runs a thread on, as it says when the thread is started or resumed */
export interface ThreadRunning {
  threadId: string;
  model: string;
  reasoningEffort: string | null;
}

export interface ThreadReadParams {
  includeTurns?: boolean;
}

export interface ThreadForkParams extends ThreadStartParams {
  threadId: string;
}

export interface ThreadRollbackParams {
  threadId: string;
  numTurns: number;
}

export interface ThreadListParams {
  cursor?: string | null;
  limit?: number | null;
  sortKey?: string | null;
  sortDirection?: 'asc' | 'desc' | null;
  modelProviders?: string[] | null;
  sourceKinds?: string[] | null;
  archived?: boolean | null;
  cwd?: string | string[] | null;
  useStateDbOnly?: boolean;
  searchTerm?: string | null;
}

export interface ConfigReadParams {
  includeLayers: boolean;
  cwd?: string | null;
}

export interface ConfigValueWriteParams {
  keyPath: string;
  value: unknown;
  mergeStrategy?: 'replace' | 'upsert';
  filePath?: string | null;
  expectedVersion?: string | null;
}

export interface TurnStartParams {
  threadId: string;
  input: Array<{ type: 'text'; text: string }>;
  cwd?: string;
  collaborationMode?: {
    mode: 'plan' | 'default';
    settings: { model: string; reasoning_effort: string | null; developer_instructions: string | null };
  };
  approvalsReviewer?: 'user' | 'auto_review';
  model?: string;
}

// ─── What the app server answers ────────────────────────────────────────────
// The fields this pack reads of each, optional where the app server may leave one out.

/** A thread as the app server keeps it */
export interface CodexThread {
  id: string;
  sessionId?: string;
  name?: string | null;
  preview?: string | null;
  cwd?: string;
  /** In seconds since the epoch */
  updatedAt?: number;
  /** Its turns, oldest first, where the read asked for them */
  turns?: CodexTurn[];
}

export interface CodexTurn {
  id: string;
  items?: CodexTurnItem[];
}

/** One thing said or done in a turn: what the user wrote in `content`, what the agent wrote or planned in `text` */
export interface CodexTurnItem {
  type: string;
  id?: string;
  text?: string;
  content?: { type?: string; text?: string }[];
}

export interface CodexPage<T> {
  data: T[];
  nextCursor?: string | null;
}

export interface CodexThreadPage extends CodexPage<CodexThread> {
  backwardsCursor?: string | null;
}

/** The user's configuration as Codex resolves it, with where each value came from when `includeLayers` asked */
export interface CodexConfig {
  config?: Record<string, unknown>;
  layers?: unknown;
}

export interface CodexModel {
  id?: string;
  model?: string;
  displayName?: string;
  isDefault?: boolean;
  hidden?: boolean;
}

/** Who Codex is signed in as, with no account when it is not, or when what it runs on needs none */
export interface CodexAccountStatus {
  account?: { type?: string; email?: string } | null;
  requiresOpenaiAuth?: boolean;
}

/** The skills found for one of the folders asked about */
export interface CodexSkills {
  skills?: { name?: string; id?: string; source?: string; path?: string }[];
}

export interface CodexMcpServer {
  name: string;
  tools?: Record<string, unknown>;
  authStatus?: string | { status?: string };
}

// ─── What the app server says of a running turn ─────────────────────────────
// The notifications and requests a turn is read from, by method, with the fields this pack reads of each. The app
// server sends others, which nothing here reads: its protocol is `codex-rs/app-server-protocol` in openai/codex.

/** Where one of a turn's tools is */
export type CodexItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined';

/** A file a turn changed: a moved one is an update of where it was, naming where it went */
export interface CodexFileChange {
  path: string;
  kind: { type: 'add' } | { type: 'delete' } | { type: 'update'; move_path?: string | null };
}

/** Something a turn says or does */
export type CodexItem =
  | { type: 'agentMessage'; id: string; text: string }
  | { type: 'plan'; id: string; text: string }
  | {
      type: 'commandExecution';
      id: string;
      command: string;
      cwd: string;
      status: CodexItemStatus;
      aggregatedOutput?: string | null;
      exitCode?: number | null;
    }
  | { type: 'fileChange'; id: string; changes: CodexFileChange[]; status: CodexItemStatus }
  | {
      type: 'mcpToolCall';
      id: string;
      server: string;
      tool: string;
      arguments?: unknown;
      status: CodexItemStatus;
      error?: { message: string } | null;
    };

/** What was used, by an answer of the model's or by the thread since it began: `outputTokens` counts the reasoning too */
export interface CodexTokenUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
}

interface CodexNotifications {
  'turn/started': { turn: { id: string } };
  'turn/completed': { turn: { id: string; status: 'completed' | 'interrupted' | 'failed'; error?: { message: string } | null } };
  'item/started': { item: CodexItem };
  'item/completed': { item: CodexItem };
  'item/agentMessage/delta': { itemId: string; delta: string };
  /** A preview: the plan is what the item holds once it is completed, which its deltas need not add up to */
  'item/plan/delta': { itemId: string; delta: string };
  'item/reasoning/summaryPartAdded': { itemId: string; summaryIndex: number };
  'item/reasoning/summaryTextDelta': { itemId: string; delta: string };
  'item/reasoning/textDelta': { itemId: string; delta: string };
  'item/autoApprovalReview/completed': { review: { status: string } };
  'guardianWarning': { message: string };
  /** Sent as each of the model's answers is in, `last` being what that one used */
  'thread/tokenUsage/updated': { tokenUsage: { total: CodexTokenUsage; last: CodexTokenUsage } };
  /** One of its requests waits for no answer any more: it had one, or the turn that asked it was stopped or is over */
  'serverRequest/resolved': { requestId: number };
  /** With `willRetry` the app server tries again by itself and the turn goes on; otherwise the turn is over */
  'error': { error: { message: string }; willRetry?: boolean; turnId: string };
}

export type CodexNotification = {
  [Method in keyof CodexNotifications]: { method: Method; params: CodexNotifications[Method] };
}[keyof CodexNotifications];

interface CodexApprovals {
  /** With no command, it is for the network access of one already running */
  'item/commandExecution/requestApproval': {
    itemId: string;
    command?: string | null;
    reason?: string | null;
    networkApprovalContext?: { host: string } | null;
  };
  /** What it would change is the item's, which was started before this asks */
  'item/fileChange/requestApproval': { itemId: string; reason?: string | null; grantRoot?: string | null };
}

export type CodexApprovalRequest = {
  [Method in keyof CodexApprovals]: { method: Method; id: number; params: CodexApprovals[Method] };
}[keyof CodexApprovals];

const APPROVALS: Record<keyof CodexApprovals, true> = {
  'item/commandExecution/requestApproval': true,
  'item/fileChange/requestApproval': true,
};

/** Whether a request of the app server's is one the user approves or declines */
export const asksForApproval = (method: string): method is keyof CodexApprovals => Object.hasOwn(APPROVALS, method);

/**
 * Something Codex asks the user before it goes on: its model's own questions, in Plan mode, and whether an MCP server's
 * tool may run, which it asks the same way
 */
export interface CodexQuestion {
  id: string;
  /** What it is about, in a word or two */
  header: string;
  question: string;
  /** The user may answer in their own words instead of with an option */
  isOther: boolean;
  /** The answer is not to be shown or kept */
  isSecret: boolean;
  /** None where the answer is the user's own words */
  options: { label: string; description: string }[] | null;
}

export interface CodexQuestionsRequest {
  method: 'item/tool/requestUserInput';
  id: number;
  params: { itemId: string; questions: CodexQuestion[] };
}

/** The answers to a request's questions, by the question's id. One with none says the user gave none */
export type CodexAnswers = Record<string, { answers: string[] }>;

/** Whether a request of the app server's is one the user answers questions for */
export const asksQuestions = (method: string): method is CodexQuestionsRequest['method'] => method === 'item/tool/requestUserInput';

// ─── Consumer handlers (per-thread notification routing) ────────────────────

export interface ConsumerHandlers {
  /** Called for what the app server says of the thread's turn */
  onNotification(notification: CodexNotification): void;
  /** Called when it asks the user to approve something. The answer is sent separately, by `respondToApproval`. */
  onApproval(request: CodexApprovalRequest): void;
  /** Called when it asks the user questions. The answers are sent separately, by `answerQuestions`. */
  onQuestions(request: CodexQuestionsRequest): void;
  /** Called when the app-server process exits unexpectedly. Consumer should clean up thread state. */
  onCrash?(error: string): void;
  /**
   * Called when this consumer is unregistered, so what a turn was holding is released.
   *
   * **Unregistering is one of the ways a turn ends, and the only one with no notification.** `killTurn`
   * interrupts the turn and unregisters, so `turn/completed` never arrives and the consumer's own
   * `finalize` never runs — which left the assistant message with a stale tail and no
   * `responseTimestamp`. A consumer's writers have a lifetime, so the registration owns their release.
   */
  onUnregistered?(): void;
}

// ─── Turn handle (stored per app thread for pause/abort) ────────────────────

export interface CodexTurnHandle {
  /** Codex app-server thread ID */
  codexThreadId: string;
  /** Active turn ID */
  turnId: string;
  /** Interrupt the running turn */
  abort(): Promise<void>;
}

/** A page of the app server's MCP server statuses */
export type ListMcpServersParams = { cursor?: string | null; limit?: number | null; detail?: 'full' | 'toolsAndAuthOnly' | null };
