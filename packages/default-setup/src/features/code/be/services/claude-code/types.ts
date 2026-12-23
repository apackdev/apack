/**
 * The lines of the Claude Code CLI's stream-json protocol, as far as the wrapper reads them.
 *
 * The CLI adds fields and line types between releases, so every shape is open: a field nobody here names is kept as it
 * came. Nothing validates a line against these types. They are what the CLI has been seen to write, and a reader checks
 * a field it cannot do without.
 */

// ─── Primitives ──────────────────────────────────────────────────────────────

/**
 * The modes `claude --permission-mode` takes, which it lists itself when given one it does not know. What each does is
 * at https://code.claude.com/docs/en/permission-modes.
 *
 * Only `default`, `plan` and `acceptEdits` ask through a `can_use_tool` control request. `bypassPermissions` and
 * `dontAsk` settle every tool without asking, and `auto` leaves the decision to a classifier.
 */
export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' | 'dontAsk' | 'auto';

export type Thinking = 'enabled' | 'adaptive' | 'disabled';

export type Effort = 'low' | 'medium' | 'high' | 'max';

export type SettingScope = 'user' | 'project' | 'local';

// ─── Stream-json stdout lines (discriminated union on `type`) ────────────────

interface PassthroughFields {
  [key: string]: unknown;
}

interface UuidLine extends PassthroughFields {
  uuid?: string;
  session_id?: string;
}

/** `{type:'user', message:{role:'user', content:...}}` — replayed user turn. */
export interface UserStreamLine extends UuidLine {
  type: 'user';
  message: {
    role: 'user';
    content: string | unknown[];
    [key: string]: unknown;
  };
  parent_tool_use_id?: string | null;
  isReplay?: boolean;
  isSynthetic?: boolean;
}

/** `{type:'assistant', message:{role:'assistant', content:[...blocks]}}` */
export interface AssistantStreamLine extends UuidLine {
  type: 'assistant';
  message: {
    role: 'assistant';
    content: unknown[];
    [key: string]: unknown;
  };
  parent_tool_use_id?: string | null;
  error?: {
    type: string;
    message: string;
    [key: string]: unknown;
  };
}

/** `{type:'stream_event', event:{...}}` — partial message chunks. */
export interface StreamEventLine extends UuidLine {
  type: 'stream_event';
  event: {
    type: string;
    [key: string]: unknown;
  };
  parent_tool_use_id?: string | null;
}

/** Tool-use progress heartbeat. */
export interface ToolProgressLine extends UuidLine {
  type: 'tool_progress';
  tool_use_id: string;
  tool_name: string;
  elapsed_time_seconds?: number;
  parent_tool_use_id?: string | null;
}

/** System lines — many subtypes, all passthrough. */
export interface SystemLine extends UuidLine {
  type: 'system';
  subtype: string;
}

/** `system/init` — the well-typed subset callers usually want. */
export interface SystemInitLine extends SystemLine {
  subtype: 'init';
  session_id: string;
  cwd?: string;
  model?: string;
  tools?: string[];
  mcp_servers?: Array<{ name: string; status: string }>;
  permissionMode?: PermissionMode;
  slash_commands?: string[];
  output_style?: string;
  claude_code_version?: string;
}

/** Rate limit warnings. */
export interface RateLimitLine extends UuidLine {
  type: 'rate_limit_event';
  rate_limit_info: Record<string, unknown>;
}

/** Tool-use summary ("Read 2 files, wrote 1 file"). */
export interface ToolUseSummaryLine extends UuidLine {
  type: 'tool_use_summary';
  summary: string;
  preceding_tool_use_ids?: string[];
}

/** Final result line — marks turn completion. */
export interface ResultLine extends UuidLine {
  type: 'result';
  subtype: string;
  is_error?: boolean;
  duration_ms?: number;
  duration_api_ms?: number;
  num_turns?: number;
  result?: string;
  stop_reason?: string | null;
  total_cost_usd?: number;
  usage?: Record<string, unknown>;
  modelUsage?: Record<string, unknown>;
  permission_denials?: Array<Record<string, unknown>>;
  structured_output?: unknown;
  errors?: string[];
}

/** Control request from CLI → wrapper. Dispatched to the control router. */
export interface ControlRequestLine extends PassthroughFields {
  type: 'control_request';
  request_id: string;
  request: {
    subtype: string;
    [key: string]: unknown;
  };
}

/** Control response — normally wrapper → CLI, but can echo on stdout too. */
export interface ControlResponseLine extends PassthroughFields {
  type: 'control_response';
  response: {
    subtype: 'success' | 'error';
    request_id: string;
    [key: string]: unknown;
  };
}

/** `control_cancel_request` — CLI withdraws a pending control request. */
export interface ControlCancelLine extends PassthroughFields {
  type: 'control_cancel_request';
  request_id: string;
}

/** `keep_alive` — NDJSON heartbeat, silently ignored by readers. */
export interface KeepAliveLine {
  type: 'keep_alive';
}

/** Fallthrough catch-all: the CLI adds new top-level types regularly. */
export interface UnknownLine extends PassthroughFields {
  type: string;
}

/**
 * Every line type we explicitly recognise. Each variant has a literal
 * `type` discriminator so a `switch(line.type)` narrows exhaustively
 * without casts. Used internally by `pump()` in `query.ts`.
 */
/** Emitted by the pump when a JSON line fails to parse. */
export interface ParseErrorLine {
  type: '__parse_error';
  raw: string;
  error: string;
}

export type KnownStreamLine =
  | UserStreamLine
  | AssistantStreamLine
  | StreamEventLine
  | ToolProgressLine
  | SystemLine
  | RateLimitLine
  | ToolUseSummaryLine
  | ResultLine
  | ControlRequestLine
  | ControlResponseLine
  | ControlCancelLine
  | KeepAliveLine
  | ParseErrorLine;

/**
 * Public stream-line type. Callers iterate these out of `query().events`.
 * Includes `UnknownLine` as a catch-all so the CLI can add new top-level
 * types without breaking the wrapper.
 */
export type StreamLine = KnownStreamLine | UnknownLine;

// ─── Query options ───────────────────────────────────────────────────────────

/**
 * Every option supported by `claude --print`. Grouped by concern.
 *
 * These translate 1:1 to CLI flags via `argsFromOptions()` — if you add a
 * field here, add the mapping there and a unit test covering it.
 */
export interface QueryOptions {
  // Turn content — string for text-only, UserInputMessage for text + images
  prompt?: string | UserInputMessage;

  // Runtime
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  cliPath?: string;

  // Model / behaviour
  model?: string;
  fallbackModel?: string;
  effort?: Effort;
  thinking?: Thinking;
  maxThinkingTokens?: number;
  maxTurns?: number;
  maxBudgetUsd?: number;
  betas?: string[];
  agent?: string;
  agents?: Record<string, { description: string; prompt: string }>;

  // Permissions
  permissionMode?: PermissionMode;
  dangerouslySkipPermissions?: boolean;
  allowedTools?: string[];
  disallowedTools?: string[];
  tools?: string[] | 'default';

  // System prompt
  systemPrompt?: string;
  appendSystemPrompt?: string;
  systemPromptFile?: string;
  appendSystemPromptFile?: string;

  // MCP / plugins / dirs
  mcpConfig?: string[];
  strictMcpConfig?: boolean;
  pluginDir?: string[];
  addDir?: string[];

  // Settings
  settings?: string;
  settingSources?: SettingScope[];

  // Structured output
  jsonSchema?: unknown;

  // Session control
  sessionId?: string;
  continue?: boolean;
  resume?: string | true;
  forkSession?: boolean;
  /** Load only messages up to this CLI message UUID (SDK/print mode). */
  resumeSessionAt?: string;
  /** Restore files to state at this user message UUID and exit. Requires resume. */
  rewindFiles?: string;
  noSessionPersistence?: boolean;
  /** Run in a git worktree for isolated file mutations. Optional name. */
  worktree?: string | true;

  // Streaming knobs
  includePartialMessages?: boolean;
  includeHookEvents?: boolean;
  replayUserMessages?: boolean;

  /**
   * Put `control_request` lines in the `handle.events` stream like any other,
   * for a consumer that answers each with `handle.respond(requestId, response)`.
   * Without it the wrapper refuses every request itself, so a caller that can't
   * ask anybody never leaves the CLI waiting.
   *
   * Stdin stays open for those answers, and the CLI waits for more of it after its
   * `result` line, so whoever sets this must call `handle.close()`.
   */
  surfaceControlRequests?: boolean;
}

// ─── Stdin messages (wrapper → CLI) ──────────────────────────────────────────

/** User message written to stdin during a stream-json conversation. */
export interface UserInputMessage {
  type: 'user';
  message: {
    role: 'user';
    content: string | Array<Record<string, unknown>>;
  };
  parent_tool_use_id?: string | null;
  session_id?: string;
}

// ─── Result facade ───────────────────────────────────────────────────────────

/** Normalised result returned from `query().result`. */
export interface QueryResult {
  sessionId: string;
  text: string;
  durationMs: number;
  numTurns: number;
  totalCostUsd: number;
  usage?: Record<string, unknown>;
  structuredOutput?: unknown;
  permissionDenials: Array<Record<string, unknown>>;
  raw: ResultLine;
}
