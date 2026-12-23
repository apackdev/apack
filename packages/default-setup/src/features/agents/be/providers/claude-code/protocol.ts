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
  | { type: 'control_cancel_request'; request_id: string }
  | ResultLine;

/** `init` comes first: the session it runs in, and the folder, which for a new worktree is known only from here */
interface SystemLine {
  type: 'system';
  subtype?: string;
  session_id?: string;
  model?: string;
  cwd?: string;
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
  request: { subtype: string; tool_name?: string; input?: Record<string, unknown> };
}

/** The last line of a turn */
export interface ResultLine {
  type: 'result';
  /** `success`, or the kind of error. One the model's API gave is a success with `is_error`, and in `result` */
  subtype?: string;
  is_error?: boolean;
  session_id?: string;
  result?: string;
  errors?: string[];
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
  modelUsage?: Record<string, { costUSD?: number } | undefined>;
}

/** What a `can_use_tool` request is answered with. One allowed is run with `updatedInput`, which it must be given */
export type PermissionResult = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string };
