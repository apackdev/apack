// What Claude Code writes and is told in a conversation (`--input-format stream-json --output-format stream-json`): a
// line of JSON each. Only what is read here is typed. The CLI adds kinds of lines, and fields to them, as it goes.

export type ClaudeLine =
  | SystemLine
  | StreamLine
  | AssistantLine
  | UserLine
  | ToolProgressLine
  | ToolSummaryLine
  | ControlRequestLine
  | ControlResponseLine
  | { type: 'control_cancel_request'; request_id: string }
  /** It has begun anew, in a session that knows nothing of what was said: what its own `/clear` does, and the other names of that */
  | { type: 'conversation_reset' }
  | ResultLine;

/** Something of the session itself. It has more kinds of these */
export type SystemLine = {
  type: 'system';
  /** The mode it is in from here on, on whichever of these lines says it */
  permissionMode?: string;
} & (InitLine | StatusLine | StateLine | TasksLine | TaskStartLine | TaskEndLine | RetryLine | DenialLine | NoticeLine);

/** Comes first: the session it runs in, and the folder, which for a new worktree is known only from here */
interface InitLine extends SpeedSaid {
  subtype: 'init';
  session_id?: string;
  model?: string;
  cwd?: string;
}

/** Whether it is in its fast mode, which it says as a turn begins, as one ends, and with what it has */
export interface SpeedSaid {
  /** In `cooldown` it is at a limit, and answers at its usual speed until it may go on */
  fast_mode_state?: 'on' | 'off' | 'cooldown';
  /** Why it is off, by a word for each reason. It gives none where its model has no such mode */
  fast_mode_disabled_reason?: string;
}

interface StatusLine {
  subtype: 'status';
  /** `compacting` while it shortens the conversation, and null once it does nothing of the kind */
  status: string | null;
}

/**
 * What it does, said where its environment has it say so. It is `idle` once it has nothing left to do and its agents are done,
 * with what its model made of their reports. A command that it left running may go on, and has it run again once that is over
 */
interface StateLine {
  subtype: 'session_state_changed';
  state: 'idle' | 'running' | 'requires_action';
}

/** All that it has under way in the background now, in the place of what it said before */
interface TasksLine {
  subtype: 'background_tasks_changed';
  /** What is `ambient` is no work of its own, and may be there for as long as it is: a watch that keeps something up to date */
  tasks: Array<{ ambient?: boolean }>;
}

/** Something of its own begins. In the background it goes on by itself, whatever the tool that began it answers */
interface TaskStartLine {
  subtype: 'task_started';
  tool_use_id?: string;
  /** Such as `local_agent`, `local_bash` for a command, or `local_workflow` */
  task_type?: string;
  is_backgrounded?: boolean;
}

/** One is over, and what came of it: what an agent says at its end, or how a command ended */
export interface TaskEndLine {
  subtype: 'task_notification';
  tool_use_id?: string;
  status: 'completed' | 'failed' | 'stopped';
  summary: string;
}

/** It could not ask the model something, and is to ask again */
export interface RetryLine {
  subtype: 'api_retry';
  retry_delay_ms: number;
  /** What it was answered with; null where nothing answered */
  error_status: number | null;
  /** Where it waits for a limit of the user's plan, when that is reset, in seconds. It does where its environment has it wait */
  usage_limit?: { resets_at: number; rate_limit_type?: string };
}

/** It keeps itself from using a tool, by a rule or its mode, and asks nobody */
interface DenialLine {
  subtype: 'permission_denied';
  tool_use_id: string;
  /** For a person, as a terminal shows it: colors and all */
  decision_reason?: string;
}

/** Something it has its user know, which its model doesn't say */
interface NoticeLine {
  subtype: 'informational';
  content: string;
  /** `warning` where it is one, and others for what is only good to know */
  level: string;
}

/** An event of the model's own stream, passed on as it came */
interface StreamLine {
  type: 'stream_event';
  event: { type?: string; delta?: { text?: string; thinking?: string } };
  parent_tool_use_id?: string | null;
}

export interface AssistantLine {
  type: 'assistant';
  /** What the session's file names the message by, which `--resume-session-at` takes */
  uuid?: string;
  /** `<synthetic>` is the model where the CLI says something in its place: that it could not be reached, say */
  message?: { model?: string; content?: Array<TextBlock | ToolUseBlock | { type: 'thinking' } | null> };
  /** Set on what an agent of its own says and does, by the tool that started that one */
  parent_tool_use_id?: string | null;
}

interface TextBlock {
  type: 'text';
  text?: string;
}

export interface ToolUseBlock {
  type: 'tool_use';
  id?: string;
  name: string;
  input?: Record<string, unknown>;
}

/** The user's message as the session keeps it, or what a tool answered */
export interface UserLine {
  type: 'user';
  uuid?: string;
  message?: { content?: string | Array<TextBlock | ToolResultBlock | null> };
  parent_tool_use_id?: string | null;
}

export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

export interface ToolProgressLine {
  type: 'tool_progress';
  tool_use_id?: string;
  elapsed_time_seconds?: number;
}

/** One line for the tools before it, in the place of what each answered */
export interface ToolSummaryLine {
  type: 'tool_use_summary';
  summary?: string;
  preceding_tool_use_ids?: string[];
}

/** Something it waits to be told, by a `control_response` of the same id */
export interface ControlRequestLine {
  type: 'control_request';
  request_id: string;
  /** `can_use_tool`, `elicitation`, or `hook_callback` where it was told which hooks are to be asked of. It has more kinds */
  request: { subtype: string } & Partial<ToolRequest & ServerRequest>;
}

/** What an `elicitation` says: an MCP server asks something of its user, fields to fill in or a link to open */
interface ServerRequest {
  mcp_server_name: string;
  message: string;
}

/** What a `can_use_tool` request says: which tool, and why its mode and its rules don't settle it */
export interface ToolRequest {
  tool_name: string;
  tool_use_id?: string;
  input: Record<string, unknown>;
  /** For a person, as a terminal shows it: colors and all */
  decision_reason?: string;
  /** The kind of reason it is, such as `rule` or `safetyCheck`. It leaves that out where it asks for an edit, or for a site */
  decision_reason_type?: string;
  /** No is what a person should get by a key pressed too soon */
  default_to_no?: boolean;
  /** What would keep it from asking about the like again, to be handed back with the answer */
  permission_suggestions?: PermissionUpdate[];
  /** It is to be allowed this once and no more, whatever is suggested: to remove the home folder, say */
  suppress_always_allow_rule?: boolean;
  /** It is asked in every mode, for only a person can go on with it */
  requires_user_interaction?: boolean;
  /** The agent that would use it, where that is one it started */
  agent_id?: string;
}

/** What it answers to what it was asked by that id */
export interface ControlResponseLine {
  type: 'control_response';
  response: { request_id: string } & ({ subtype: 'success'; response?: Record<string, unknown> } | { subtype: 'error'; error: string });
}

/** What it answers as it is told that a conversation begins: what it has where it was started */
export interface Inventory extends SpeedSaid {
  /** Which version it is. An older one leaves that out */
  claude_code_version?: string;
  /** What a message may begin with after a slash. At the end of what each does it says whose it is, where it doesn't come with the CLI */
  commands: Array<{
    name: string;
    description: string;
    /** What may follow the name. It is empty where nothing says so */
    argumentHint: string;
    /** It comes with the CLI */
    builtin?: boolean;
  }>;
  /** The agents that it can have do something */
  agents: Array<{ name: string; description: string }>;
  models: ListedModel[];
}

/** One of the models it offers. The first is called `default`, which is whichever its maker takes for the best one to begin with */
export interface ListedModel {
  /** What `--model` names it by: a short name such as `opus`, or a whole one that its user's settings have */
  value: string;
  /** The one that it stands for at present */
  resolvedModel?: string;
  displayName: string;
  /** What it is good for. Where it is called by a short name, the whole one comes first: `Opus 5.5 · Best for …` */
  description: string;
  supportedEffortLevels?: string[];
  supportsFastMode?: boolean;
}

/** What it answers as it is asked for its settings, as far as it is read here. All that its user has set is in it, keys too */
export interface SettingsAnswer {
  /** What its files say, one over the other */
  effective: { model?: string };
  /** What it goes by, whoever or whatever decided that */
  applied: { model: string; effort?: string | null };
}

/**
 * Its model has said all it has to. What it left under way in the background goes on: once that is done, its model is asked
 * again, and another of these comes. The last says how it went
 */
export interface ResultLine extends SpeedSaid {
  type: 'result';
  /** `success`, or the kind of error. One the model's API gave is a success with `is_error`, and in `result` */
  subtype?: string;
  is_error?: boolean;
  session_id?: string;
  /** The line that it is about, where whoever wrote that gave it a `uuid` */
  user_message_uuid?: string;
  result?: string;
  errors?: string[];
  /**
   * What each model was used for since the one before, by an agent of its own too. Its `usage` leaves the agents out, and its
   * `total_cost_usd` runs from the start of the session
   */
  model_usage_since_last_result?: Record<string, ModelUsage>;
}

export interface ModelUsage {
  inputTokens?: number;
  /** `thinkingTokens` of them thought, and not said */
  outputTokens?: number;
  thinkingTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  /** What the API would take for that, in US dollars */
  costUSD?: number;
}

/** What each kind of request is answered with. Of an `elicitation`, and of a change that a hook is asked of, nothing but no */
export type ControlAnswer = PermissionResult | { action: 'decline' } | { decision: 'block'; reason: string };

/** What a `can_use_tool` request is answered with. One allowed is run with `updatedInput`, which it must be given */
export type PermissionResult =
  | { behavior: 'allow'; updatedInput: Record<string, unknown>; updatedPermissions?: PermissionUpdate[] }
  | { behavior: 'deny'; message: string };

/** What an answer changes of what it may do. It has more kinds of these, which take something back */
export type PermissionUpdate = {
  /** Where it is kept. `session` is for as long as the process lives, and most of the others are files of its settings */
  destination: 'session' | 'localSettings' | 'projectSettings' | 'userSettings' | 'cliArg';
} & (
  | { type: 'setMode'; mode: string }
  | { type: 'addRules'; rules: PermissionRule[]; behavior: 'allow' | 'deny' | 'ask' }
  | { type: 'addDirectories'; directories: string[] }
);

/** What a tool may be used for, or the tool whatever it is used for */
export interface PermissionRule {
  toolName: string;
  ruleContent?: string;
}
