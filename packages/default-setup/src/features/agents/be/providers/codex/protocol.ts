// What the Codex app server is asked, asks and says: JSON-RPC without its `jsonrpc` field, a line of JSON each. Only what
// is used here is typed. All of it is `codex-rs/app-server-protocol` in openai/codex.

// ─── What it is asked ────────────────────────────────────────────────────────

/** Each request by its method: what it takes, and what it answers */
export interface CodexMethods {
  'initialize': {
    takes: { clientInfo: { name: string; version: string }; capabilities: { experimentalApi: boolean } };
    /** It calls itself what the app does, with its own version, before what says those of the system and the app: `apack/0.174.0 (…) …` */
    answers: { userAgent: string };
  };
  'thread/start': { takes: ThreadOptions & { cwd: string }; answers: ThreadOpened };
  'thread/resume': { takes: ThreadOptions & { threadId: string; excludeTurns: true }; answers: ThreadOpened };
  /** A copy of the thread, whose turns are called what they are in that. It ends with `lastTurnId`, where that is given */
  'thread/fork': {
    takes: ThreadOptions & { threadId: string; cwd: string; excludeTurns: true; lastTurnId?: string };
    answers: ThreadOpened;
  };
  'thread/read': { takes: { threadId: string; includeTurns: boolean }; answers: { thread: CodexThread } };
  /** A turn of the thread by itself, which is over once the thread is its summary */
  'thread/compact/start': { takes: { threadId: string }; answers: unknown };
  'thread/list': { takes: ThreadQuery; answers: { data: CodexThread[]; nextCursor?: string | null } };
  'thread/name/set': { takes: { threadId: string; name: string }; answers: unknown };
  /** What the next turn of it is to run on, whatever that is */
  'thread/settings/update': { takes: TurnOptions & { threadId: string }; answers: unknown };
  /** Has its model know of a message that begins no turn. It is in no turn that Codex reads back either, and calls no skill */
  'thread/inject_items': { takes: { threadId: string; items: ModelMessage[] }; answers: unknown };
  'turn/start': { takes: TurnOptions & { threadId: string; input: UserInput[] }; answers: unknown };
  /** Answers once the turn is stopped, which `turn/completed` says as well */
  'turn/interrupt': { takes: { threadId: string; turnId: string }; answers: unknown };
  /** Has a turn that goes on ask somebody else from here on. What it has asked stays with whoever it asked */
  'turn/settings/update': {
    takes: { threadId: string; turnId: string; approvalsReviewer: string };
    answers: { status: 'applied' | 'targetUnavailable' };
  };
  'account/read': {
    takes: { refreshToken: boolean };
    answers: { account?: { type?: string; email?: string } | null; requiresOpenaiAuth?: boolean };
  };
  /** The configuration as it holds in a folder, every layer of it put together, and each by itself where that is asked for */
  'config/read': {
    takes: { includeLayers: boolean; cwd?: string };
    answers: { config?: Record<string, unknown>; layers?: ConfigLayer[] | null };
  };
  'config/value/write': { takes: { keyPath: string; value: unknown; mergeStrategy: 'replace' }; answers: unknown };
  'model/list': { takes: { limit: number; includeHidden: boolean }; answers: { data: CodexModel[] } };
  /** For each of the folders, the skills it finds there */
  'skills/list': { takes: { cwds?: string[]; forceReload: boolean }; answers: { data: Array<{ skills?: CodexSkill[] }> } };
  'mcpServerStatus/list': { takes: { limit: number; detail: 'toolsAndAuthOnly' }; answers: { data: McpServer[] } };
}

/** What one file sets, or the folder of a repository that such a file would be in */
export interface ConfigLayer {
  name: { type: string; /** Where it is a repository's */ dotCodexFolder?: string };
  config: Record<string, unknown>;
  /** Why it isn't gone by, where it isn't */
  disabledReason?: string | null;
}

export interface CodexModel {
  id: string;
  displayName?: string;
  description?: string;
  isDefault?: boolean;
  hidden?: boolean;
  /** From the least on */
  supportedReasoningEfforts?: Array<{ reasoningEffort: string }>;
  defaultReasoningEffort?: string;
  /** How fast it can answer, but for its usual speed: each with what that gives and takes, for a person */
  serviceTiers?: Array<{ id: string; description: string }>;
  /** The one it is meant to be used at. The server leaves it to whoever starts a turn */
  defaultServiceTier?: string | null;
}

export interface CodexSkill {
  name: string;
  /** What it is for, as its model is told that */
  description: string;
  /** The same for a person, where whoever wrote it said so: in a file of its own, or else in the skill's */
  interface?: { shortDescription?: string | null } | null;
  shortDescription?: string | null;
  /** Its file */
  path: string;
  /** Not where its user has switched it off */
  enabled: boolean;
}

interface McpServer {
  name: string;
  tools?: Record<string, unknown>;
  authStatus?: string;
}

/** What a thread is opened on. A thread the server has open already keeps what it was opened with */
export interface ThreadOptions {
  model?: string;
  sandbox: string;
  /** Whether it asks at all, in the words of its user's configuration. Whoever opens a thread again with none has the one it had */
  approvalPolicy?: unknown;
  /** Who is asked */
  approvalsReviewer: string;
  /** Over the user's own configuration, by its keys */
  config: Record<string, unknown>;
  developerInstructions?: string;
}

export interface ThreadOpened {
  thread: CodexThread;
  /** The one that is configured, and of a thread that is opened again the one it was last on */
  model?: string;
  cwd?: string;
}

interface ThreadQuery {
  limit: number;
  cursor?: string;
  cwd?: string;
  sortKey: 'updated_at';
  sortDirection: 'desc';
  /** Where the threads were started; it lists the terminal's alone where this is not given */
  sourceKinds: string[];
  archived: boolean;
}

/** What a turn runs on, and those after it until told otherwise */
export interface TurnOptions {
  cwd: string;
  model?: string;
  effort?: string;
  /** How fast its model answers: a tier that this has, or null for its usual speed. The thread goes on at the one it was last told */
  serviceTier: string | null;
  approvalsReviewer: string;
  sandboxPolicy: SandboxPolicy;
  /** A mode names the model and effort it runs on, over the turn's own */
  collaborationMode?: {
    mode: 'plan' | 'default';
    settings: { model: string; reasoning_effort: string | null; developer_instructions: null };
  };
}

export type SandboxPolicy =
  | { type: 'readOnly' }
  | { type: 'workspaceWrite'; writableRoots: string[]; networkAccess: boolean }
  | { type: 'dangerFullAccess' };

/** What a turn is told: text, or an image by its address, which may hold all of it (`data:`) */
export type UserInput =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string }
  /** A skill whose text is to go with the words. It is found by `path` */
  | { type: 'skill'; name: string; path: string };

/** A message as the API of its models has it */
export interface ModelMessage {
  type: 'message';
  role: 'user';
  content: Array<{ type: 'input_text'; text: string }>;
}

/** A session, as Codex calls it */
export interface CodexThread {
  id: string;
  name?: string | null;
  /** The start of what the user said first */
  preview?: string | null;
  cwd?: string;
  /** The one it was last on */
  model?: string;
  /** In seconds since the epoch */
  updatedAt?: number;
  /** Oldest first, where they were asked for */
  turns?: CodexTurn[];
  /** The thread whose agent started this one, for an agent of its own to work in */
  parentThreadId?: string | null;
  /** What that agent is called, and what it is for */
  agentNickname?: string | null;
  agentRole?: string | null;
}

export interface CodexTurn {
  id: string;
  /** In seconds since the epoch */
  startedAt?: number | null;
  /** What was said and done in it: the user's words are in `content`, the agent's and its plans in `text` */
  items?: Array<{ type: string; text?: string; content?: Array<{ type?: string; text?: string }> }>;
}

// ─── What it says of a turn ──────────────────────────────────────────────────

/** Its notifications, by method. Each has the `threadId` it is of, but the first */
interface Notifications {
  /** Of one that is new, or a copy: not of one that was there and is opened again */
  'thread/started': { thread: { id: string; forkedFromId?: string | null } };
  /** `rootTurnId` is its own id, or that of the turn it is work for, where an agent takes it that Codex started for that one */
  'turn/started': { turn: { id: string; rootTurnId?: string | null } };
  'turn/completed': { turn: { id: string; status: 'completed' | 'interrupted' | 'failed'; error?: { message: string } | null } };
  'item/started': { item: CodexItem };
  'item/completed': { item: CodexItem };
  'item/agentMessage/delta': { itemId: string; delta: string };
  'item/reasoning/summaryTextDelta': { itemId: string; summaryIndex: number; delta: string };
  'item/reasoning/textDelta': { itemId: string; delta: string };
  /** After each of the model's answers, and again where nothing more was used */
  'thread/tokenUsage/updated': { turnId: string; tokenUsage: ThreadUsage };
  /** One of its requests waits for no answer any more: it had one, or the turn that asked is over */
  'serverRequest/resolved': { requestId: number };
  /** With `willRetry` it tries again by itself; otherwise the turn is about to end as failed */
  'error': { error: { message: string; codexErrorInfo?: CodexErrorKind | null }; willRetry?: boolean };
}

/** Of an error: a name, or one with what the model's API answered where a request to it failed */
export type CodexErrorKind = string | { [name: string]: { httpStatusCode?: number | null } };

export type CodexNotification = { [Method in keyof Notifications]: { method: Method; params: Notifications[Method] } }[keyof Notifications];

export interface ThreadUsage {
  /** Since the thread began, and for a copy since the first did. Once it no longer fits its model, only that it is full */
  total: TokenCounts;
  /** For the last answer. Once the thread was shortened, only how long that left it */
  last: TokenCounts;
  /** How much its model can be told at once */
  modelContextWindow?: number | null;
}

export interface TokenCounts {
  /** All below, or by itself where that is all it says */
  totalTokens: number;
  /** `cachedInputTokens` of them from the cache */
  inputTokens: number;
  cachedInputTokens: number;
  /** `reasoningOutputTokens` of them thought, and not said */
  outputTokens: number;
  reasoningOutputTokens: number;
}

/** What a turn says or does. Others there are, which nothing here reads: the user's message, a train of thought */
export type CodexItem = MessageItem | ToolItem | CompactionItem;

/** It shortens the thread to a summary, from the item's start to its end */
interface CompactionItem {
  type: 'contextCompaction';
  id: string;
}

interface MessageItem {
  type: 'agentMessage' | 'plan';
  id: string;
  text: string;
}

export type ToolItem = {
  id: string;
  status: 'inProgress' | 'completed' | 'failed' | 'declined';
  durationMs?: number | null;
} & (
  | {
      type: 'commandExecution';
      command: string;
      cwd: string;
      commandActions?: CommandAction[];
      aggregatedOutput?: string | null;
      exitCode?: number | null;
    }
  | { type: 'fileChange'; changes: FileChange[] }
  | { type: 'mcpToolCall'; server: string; tool: string; arguments?: unknown; error?: { message: string } | null }
);

/** Something a command does, as far as it can tell: it reads files and looks through them by commands alone */
export interface CommandAction {
  type: 'read' | 'listFiles' | 'search' | 'unknown';
}

/** A file that was changed. One that was moved is an update of where it was, which says where it went */
export interface FileChange {
  path: string;
  kind: { type: 'add' } | { type: 'delete' } | { type: 'update'; move_path?: string | null };
}

// ─── What it asks ────────────────────────────────────────────────────────────

/** What it waits for the user to answer, by method. Each has the `threadId` it is of */
interface Requests {
  /** With no command, it is for the network, which a command that runs already reaches for */
  'item/commandExecution/requestApproval': {
    itemId: string;
    command?: string | null;
    cwd?: string | null;
    reason?: string | null;
    networkApprovalContext?: { host: string } | null;
  };
  /** What it would change is on the item, which was started before this is asked */
  'item/fileChange/requestApproval': { itemId: string; reason?: string | null; grantRoot?: string | null };
  /** Its model's own questions, and those of a tool it was given */
  'item/tool/requestUserInput': { itemId: string; questions: CodexQuestion[] };
  /**
   * What an MCP server asks of its user: fields to fill in, or a link to open. Codex itself asks so too whether a tool of one may
   * be used, where that doesn't say that it only reads
   */
  'mcpServer/elicitation/request': { serverName: string; message: string; _meta?: ToolApproval | object | null };
}

/** What says that it is Codex that asks, for a tool of the server */
export interface ToolApproval {
  codex_approval_kind: 'mcp_tool_call';
  tool_name: string;
  /** What the tool is to be given */
  tool_params?: Record<string, unknown>;
}

export type CodexRequest = { [Method in keyof Requests]: { method: Method; id: number; params: Requests[Method] } }[keyof Requests];

/** What each is told where nobody is there to answer it. Codex waits on one that has no answer */
export const UNANSWERED: { readonly [Method in keyof Requests]: object } = {
  'item/commandExecution/requestApproval': { decision: 'decline' },
  'item/fileChange/requestApproval': { decision: 'decline' },
  'item/tool/requestUserInput': { answers: {} },
  'mcpServer/elicitation/request': { action: 'decline' },
};

export interface CodexQuestion {
  id: string;
  /** What it is about, in a word or two */
  header: string;
  question: string;
  /** Whether the user may answer in words of their own */
  isOther: boolean;
  /** Whether the answer is not to be shown or kept */
  isSecret: boolean;
  /** None where only the user's own words will do */
  options: Array<{ label: string; description: string }> | null;
}
