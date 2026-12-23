export type * from './export-types.ts';
import type { PackShapes, PackSchema } from '#generated/ears.ts';
import type { IdOf, Held } from '@apackdev/sdk/define';
type Simplify<T> = { [K in keyof T]: T[K] } & {};
import type { PermissionMode } from '#features/code/be/services/claude-code/types.ts';

import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import type { Message, Thread } from '../entities.ts';
import type { settings } from '../settings.ts';

// Block-based interaction system (composable architecture)
export type BlockType = string;

export interface BlockConfig {
  type: string;
  props: Record<string, unknown>;
}

/**
 * A block as a read hands it back: what it holds, and **which block it is**.
 *
 * A message may hold two blocks of one type, so a type does not address one. A window splicing a streamed
 * run into a block another writer also writes needs the row, which the feed names.
 *
 * It is not on `BlockConfig`, which is what a caller passes to *create* a block and has no row yet.
 */
export interface StoredBlock extends BlockConfig {
  id: IdOf;
}

// Tool-activity block — collapsible group of Claude Code tool calls within one turn.
// Replaces the prior per-tool `> 🔧 name` blockquote spam with a single compact
// group that shows a live status label while streaming and freezes to a summary
// line once the turn ends. See design doc in `.claude/plans/` for full rationale.
export interface ToolActivityEntry {
  /** Stable id. Usually the CLI's `tool_use_id`. */
  id: string;
  /** Tool name as reported by the CLI: Read, Write, Edit, Glob, Grep, Bash, … */
  tool: string;
  /** One-line human summary of the input (e.g. a truncated file path). */
  summary: string;
  /** Row status drives the per-row icon and label. */
  status: 'running' | 'ok' | 'denied' | 'error';
  /** Wall-clock duration once the tool has reported progress/completion. */
  durationMs?: number;
  /** One-line output summary if the tool reported one (e.g. "3 matches"). */
  outputSummary?: string;
  /** Optional full details revealed when the row is expanded. */
  details?: { input?: unknown; output?: string; error?: string };
}

export interface ToolActivityBlockProps {
  /** Tool entries in arrival order. Append-only during the turn. */
  entries: ToolActivityEntry[];
  /**
   * Live status label shown when collapsed (e.g. "Reading 3 files…").
   *
   * **Derived, so nothing writes it.** It is `computeLabel(entries, state, phase)`, which the block that
   * shows it computes; storing it made every tool event a write of the block's row. Optional because a
   * block written before that was true may still carry one.
   */
  label?: string;
  /** Group state — drives spinner visibility and label tense. */
  state: 'streaming' | 'done' | 'error';
  /** Initial open/closed state. User toggles win after first interaction. */
  defaultOpen?: boolean;
  /** Optional pointer to a promoted artifact (Phase C). */
  artifactRef?: { artifactId: string; label: string };
}

// Thinking block — collapsible display of extended thinking content from Claude.
export interface ThinkingBlockProps {
  /** Accumulated thinking text. */
  content: string;
  /** Collapsed header label (e.g. "Thinking…" or "Thought for 3s"). */
  label: string;
  /** Block state — drives spinner visibility. */
  state: 'streaming' | 'done';
  /** Initial open/closed state. Collapsed by default. */
  defaultOpen?: boolean;
}

export interface FileReference {
  name: string;
  path: string;
  typeLabel: string;
  isImage: boolean;
  previewUrl?: string;
}

export interface ImageReference {
  url: string;
  name: string;
}

export type ContextReferenceType = 'thread' | 'document' | 'note' | 'task' | 'tasklist' | 'folder';

export interface ContextReference {
  refType: ContextReferenceType;
  refId: string;
  shortCode: string;
  label: string;
}

export interface MessageReferences {
  images?: ImageReference[];
  files?: FileReference[];
  context?: ContextReference[];
}

/**
 * Shapes a block can emit back to the backend when the user interacts
 * with it. Non-discriminated on purpose — text and choice blocks emit
 * raw primitives on submit (TextInput.vue:207, ChoiceInput.vue:225),
 * while approval and cancel blocks emit tagged objects
 * (InteractionContainer.vue:156-167). Wrapping the primitives into
 * `{ type: 'text', value: string }` etc. would be a wire-shape break,
 * so we encode the reality instead: a union of every observed shape
 * with no synthetic discriminator.
 *
 * Consumers MUST narrow before using the value, and each narrows where it
 * reads it rather than through a shared parser. Approval is the worked
 * example: `CC: Route Response` (content/actions/claude-code/route-response.ts)
 * counts a response as a deny only when it says so —
 * `approved === false || cancelled === true` — having already established
 * that it answers the pending control request it is routing.
 *
 * When adding a new block type, extend this union first and narrow at the
 * site that reads it.
 *
 * `blockResponse?: unknown` at the storage boundary is more defensive than
 * assuming the union is exhaustive; the event-level and field-level types use
 * the union, because every emit matches one of its arms.
 */
export type BlockResponse =
  /** Approval buttons: ApprovalButtons `handleApprove`/`handleDeny`, and `handleOption`, whose options add what they mean. */
  | { approved: boolean; reason?: string; decision?: string; autoAccept?: boolean; clearContext?: boolean }
  /** Cancel path: InteractionContainer `handleCancel`. */
  | { cancelled: true }
  /** Text input (single or multiline) and single-select choice emit a raw string. */
  | string
  /** Multi-select choice emits a raw string array (of choice ids). */
  | string[]
  /** A folder or file picker shown with toggles: InteractionContainer `handleSubmitFrom`, naming the block answered. */
  | { path: string | string[]; toggles: Record<string, boolean>; _source?: string }
  /** What a question block asked: QuestionInput, each answer by its question's id. */
  | { answers: Record<string, QuestionAnswer> };

/** A question of a question block, and what it can be answered with */
export interface BlockQuestion {
  /** What its answer is given by, which no other question of the block has */
  id: string;
  /** What it is about in a word or two, which tells it from the others */
  header?: string;
  question: string;
  options: Array<{ id: string; label: string; description?: string }>;
  multiSelect?: boolean;
  /** Whether the user may answer in their own words, which they may unless told otherwise */
  allowCustom?: boolean;
}

/** An answer to a question: the options taken, by their ids, and what the user wrote, beside them or alone */
export interface QuestionAnswer {
  selected: string[];
  words?: string;
}

/**
 * Free-form per-thread scratchpad for features that need to persist small
 * amounts of state alongside a thread. Keys are namespaced by feature name
 * (e.g. `claudeCode`) so multiple features don't collide. Anything goes
 * under a feature key — this is intentionally untyped at the container
 * level so new contributors don't need to edit this file.
 */
export interface ThreadContext {
  claudeCode?: {
    sessionId?: string;
    lastTurnAt?: number;
    cwd?: string;
    // Persistent session data (single source of truth — artifact is derived)
    model?: string;
    startedAt?: number;
    turns?: number;
    totalCostUsd?: number;
    chatState?: string;
    toolCallCount?: number;
    permissionMode?: string;
    useWorktree?: boolean;
    sessionError?: string;
    [key: string]: unknown;
  };
  [featureKey: string]: unknown;
}

/** The kinds a thread links to another thread with */
export const ThreadRelations = ['parent_of', 'blocks', 'duplicates'] as const;
export type ThreadRelation = (typeof ThreadRelations)[number];
/**
 * A link as the link form names it, from the thread it is on: a kind it links out with, or `blocked by`, the other
 * thread's `blocks` link to it. A block is stored one way only, so a loop of blocks is one walk of one kind
 */
export type ThreadLinkRelation = ThreadRelation | 'blocked by';

export type ThreadLinkItem = Pick<ThreadEntity, 'id' | 'status' | 'timestamp' | 'topic'> & {
  shortCode: ThreadTypeShortCode;
  relation: ThreadLinkRelation;
};

export type ThreadEditFields = Simplify<
  Pick<ThreadEntity, 'topic' | 'instructions'> & { status?: ThreadEntity['status'] } & { tags?: string[] } & {
    // Just tag names
    context?: ThreadContext;
  } & ThreadLinkedFields // Free-form per-feature state (see ThreadContext)
>;
export type ThreadLinkedFields = {
  linkedThreads?: ThreadLinkItem[];
};

export type ThreadCreateData = Simplify<
  ThreadEditFields & {
    role?: PackSchema['roles']; // Optional role to grant (e.g., for special threads like birth)
    forcedMode?: string; // Optional forced mode name for special threads
    pinned?: boolean; // Pin the thread tab in the UI
  }
>;
export type ThreadViewData = Simplify<
  ThreadCreateData & {
    id: ThreadEntity['id'];
    /** `''` while the view holds a thread not yet created */
    shortCode: ThreadTypeShortCode | '';
    status: ThreadEntity['status'];
    timestamp: ThreadEntity['timestamp'];
    archived?: ThreadEntity['archived'];
    lastMessageTimestamp?: ThreadEntity['lastMessageTimestamp'];
    messages?: ThreadExtendedData['messages'];
  }
>;

export type ThreadExtended = Simplify<ThreadEntity & ThreadExtendedData & { parentId?: string }>;
export type ThreadExtendedData = ThreadLinkedFields & {
  messages?: Partial<Message>[];
  tags?: string[]; // Tag names from thread entity
  // Core fields included so SET_VIEW_DATA can populate the view even when
  // the thread isn't in the frontend's context.threads list.
  topic?: string;
  instructions?: string;
  status?: string;
  pinned?: boolean;
  archived?: boolean;
  shortCode?: ThreadTypeShortCode;
  timestamp?: number;
  lastMessageTimestamp?: number;
};

/** A thread as a read gives it back: its declared fields and its short code */
export type ThreadEntity = PackShapes['Thread'];

/** A thread's short code, `THR-<n>`: the engine numbers it with the prefix the entity declares */
export type ThreadTypeShortCode = Thread['shortCode'];

// ---- Chat/Agent types (merged from agent system) ----

export type AgentThreadData = {
  id?: ThreadEntity['id'];
  shortCode?: ThreadTypeShortCode;
  topic: ThreadEntity['topic'];
  instructions: ThreadEntity['instructions'];
  status: ThreadEntity['status'];
  timestamp: ThreadEntity['timestamp'];
  messages: ThreadExtendedData['messages'];
  artifacts: ArtifactItem[];
  forcedMode?: ThreadEntity['forcedMode'];
  pinned?: boolean;
  chatState?: string;
  context?: ThreadContext;
};

/**
 * A thread as the chat shows it, without its messages: the \`chat\` view. The page of messages it lists is ids in
 * display order (queued last); each message's content is its own \`message\` view, so streaming text into one re-runs
 * that view alone and leaves the page, which reads no message's content, where it is.
 */
export type ChatPage = Omit<AgentThreadData, 'id' | 'messages' | 'artifacts'> & {
  id: ThreadEntity['id'];
  messageIds: IdOf[];
  /** Whether messages older than the page's first exist */
  hasMore: boolean;
};

/** A thread as its detail page shows it: its fields, its links, and its messages' ids (the \`detail\` view) */
export type ThreadDetailView = Omit<ThreadExtendedData, 'messages'> & {
  id: ThreadEntity['id'];
  messageIds: IdOf[];
};

/** An open tab's thread: its label, whether it is pinned, and its artifacts (the \`tab\` view) */
export type ThreadTabView = {
  topic: string;
  pinned?: boolean;
  artifacts: ArtifactItem[];
};

/** What a window's chat starts from: the thread to open, the tabs every window opens, and the settings */
export type ChatStart = {
  currentThreadId: ThreadEntity['id'] | null;
  tabs: Array<{ id: ThreadEntity['id']; label: string; pinned?: boolean }>;
  /** The threads feature's settings now; each change after reaches the surface as \`FEATURE_SETTINGS_UPDATED\` */
  settings: ThreadsSettings;
};

export interface Tab {
  id: string;
  label: string;
  artifacts: ArtifactItem[];
  selectedArtifactId?: string;
  pinned?: boolean;
  groupId?: string;
}

export type ArtifactType = string;

// ─── Claude Code artifact content shapes ─────────────────────────────────────
// Documentation types — `ArtifactEntity.content` is `unknown` at the storage
// layer, these shapes just describe the expected payload for each artifact
// so renderers can be written against a known structure.

export interface ClaudeSessionArtifactContent {
  /** Claude CLI session id (empty string until the first system/init event). */
  sessionId: string;
  /** Model name reported by the CLI ("claude-sonnet-4-6" etc.). */
  model: string;
  /** Working directory the CLI is running in. */
  cwd: string;
  /** Epoch ms when the session artifact was created. */
  startedAt: number;
  /** Epoch ms of the most recent turn. */
  lastTurnAt: number;
  /** Number of turns executed in this session. */
  turns: number;
  /** Running cost total in USD across all turns. */
  totalCostUsd: number;
  /** High-level chat state. Drives the status indicator and pause button. */
  chatState: 'idle' | 'working' | 'paused';
  /** Total tool calls across all turns in this session. */
  toolCallCount: number;
  /** Last 3 tools executed (rolling window, most recent last). */
  recentTools?: Array<{ name: string; summary: string; at: number }>;
  /**
   * Permission policy for the next turn. Mutated by the user via the
   * session artifact's segmented control in the right panel and read by
   * `chat.ts` at action entry. The three useful values are:
   *   - `'default'` — CLI emits `can_use_tool` per Edit/Write/Bash (Ask mode)
   *   - `'acceptEdits'` — CLI auto-approves Edit/Write (Auto mode); Bash still prompts
   *   - `'plan'` — read-only; CLI produces a plan, makes no file changes
   * Other `PermissionMode` variants are allowed by the type but not
   * surfaced in the UI. Optional for backwards compat with artifacts
   * persisted before this field existed; readers coalesce to `'default'`.
   */
  permissionMode?: PermissionMode;
  /** Threshold percentages that have already fired an alert (avoids re-alerting). */
  alertedThresholds?: number[];
  /** Full context usage breakdown from CLI `/context` query (populated after each turn). */
  contextUsage?: {
    model: string;
    totalTokens: number;
    maxTokens: number;
    percentage: number;
    categories: Array<{ name: string; tokens: number; percentage: number }>;
    memoryFiles?: Array<{ type: string; path: string; tokens: number }>;
    skills?: Array<{ name: string; source: string; tokens: number }>;
  };
}

/** What an agent's turn changed, and what taking it back needs */
export interface AgentTurnChanges {
  /** The folder the turn worked in: the copies are of its repository, and the paths are that repository's */
  directory: string;
  /** The copy of the working tree taken as the turn started */
  checkpoint: string;
  changes: { path: string; change: 'added' | 'modified' | 'deleted' }[];
  /**
   * Those of the files that may hold the user's own work, done while the turn ran: a command of the agent's may have
   * written them as well, so taking the turn back asks about them first
   */
  maybeYours?: string[];
  /**
   * The copy of those files as the turn left them, which its diff is read to and which tells whether anything was done
   * to them since, and the ones too large to be copied; absent when it could not be taken
   */
  ended?: { checkpoint: string; notKept: string[] };
}

export interface DiffArtifactContent {
  files: Array<{
    path: string;
    /** Unified diff text for this file. */
    patch: string;
    added: number;
    removed: number;
    changeType: 'added' | 'modified' | 'deleted' | 'renamed';
  }>;
  /** Aggregate summary e.g. "12 files, +420 -87". */
  summary: string;
  /** For an agent's turn, what it changed, and what came of asking to take it back (`Take Back Turn`) */
  turn?: AgentTurnChanges & {
    /** The files are as they were before the turn */
    takenBack?: boolean;
    /** Nothing was put back yet: these files were changed again since the turn, and the user is asked about them */
    changedSince?: string[];
    /** Asked about with those, or alone: the ones of `maybeYours` that were not changed again since */
    changedDuring?: string[];
    /** Why the turn could not be taken back */
    notTakenBack?: string;
  };
}

/** A plan artifact's status: the plan-approval block moves it from draft */
export type PlanStatus = 'draft' | 'approved' | 'in-progress' | 'completed' | 'rejected';

/** A plan artifact's content, as the plan action helper writes it and the plan viewer reads it */
export interface PlanArtifactContent {
  /** Raw markdown notes body. Phase D-min uses this as the only content field. */
  notes: string;
  /** Overall plan status. Approve/Reject buttons mutate this. */
  status: PlanStatus;
  /** Structured steps. Phase D-min leaves this empty; full Phase D will parse from notes. */
  steps: Array<{
    id: string;
    title: string;
    description?: string;
    status: 'pending' | 'in-progress' | 'done' | 'skipped';
  }>;
  /** Git branch the plan was created on. */
  branch?: string;
  /** PR number associated with this plan. */
  prNumber?: string;
}

// ── This feature's settings ───────────────────────────────────────────────
// Its own shape, which the app stores without knowing: the app owns the document, each feature its slice.
export interface AgentPhase {
  id: string;
  name: string;
  description: string;
  color?: string; // optional hex (e.g. '#3B82F6') — tints the chat phase selector
}

export interface AgentMode {
  id: string;
  name: string;
  description: string;
  phases?: AgentPhase[];
  hidden?: boolean;
  disabled?: boolean;
}

export interface QuickPrompt {
  id: string;
  text: string;
}

// ── Settings types ────────────────────────────────────────────────────────

export interface ThreadStatusOption {
  label: string;
  color: string; // Hex color value
}

export interface ThreadTagOption {
  name: string;
  color?: string; // Optional hex color value
}

export interface ChatStateConfig {
  id: string;
  label: string;
  color: string;
  busy: boolean;
}

export type ThreadsSettings = Held<typeof settings>;

export type AgentSettings = ThreadsSettings['chat'];

// System-private entity type

/**
 * A message a search of the threads matched: where it is, and a window of its text around the first match, with each
 * match's place in the window, start and end in UTF-16 units, as a string's indexes count them
 */
export interface MessageSearchResult {
  messageId: string;
  threadId: string;
  topic: string;
  sender: Message['sender'];
  timestamp: number;
  snippet: string;
  marks: Array<[start: number, end: number]>;
  /** Whether the window starts after the text does, or ends before it */
  clippedStart: boolean;
  clippedEnd: boolean;
}

export type IncomingThreadsEvents =
  | { type: 'VIEW_THREAD'; threadId: string }
  | { type: 'PAUSE_TURN'; threadId: string }
  | { type: 'INTERACTIVE_MSG_RESPONSE'; messageId: string; threadId: string; response: BlockResponse }
  | { type: 'REVERT_THREAD'; messageId: string; threadId: string; restoreFiles?: boolean; userCliUuid?: string }
  | { type: 'SUMMARIZE_THREAD'; messageId: string; threadId: string }
  | { type: 'TOGGLE_COMPACTED'; markerId: string; compacted: boolean }
  | { type: 'DELETE_MESSAGE'; messageId: string }
  | { type: 'FORWARD_BRAIN_EVENT'; eventType: string; payload?: unknown }
  | { type: 'CLIENT_CONNECTED' }
  | { type: 'THREAD_DELETED'; threadId: string };

/** A message a user sends in the chat, to a thread or to start one */
export type UserMessage = {
  text: string;
  mode?: string;
  phase?: string;
  threadId?: string;
  references?: {
    images?: { url: string; name: string }[];
    files?: { name: string; path: string; typeLabel: string; isImage: boolean }[];
    context?: {
      refType: 'thread' | 'document' | 'note' | 'task' | 'tasklist' | 'folder';
      refId: string;
      shortCode: string;
      label: string;
    }[];
  };
  cwdOverride?: string;
  forceDirectoryPicker?: boolean;
};

/** A slash command a user runs in the chat, in a thread or to start one */
export type UserCommand = {
  command: string;
  text: string;
  mode?: string;
  phase?: string;
  threadId?: string;
  references?: {
    images?: { url: string; name: string }[];
    files?: { name: string; path: string; typeLabel: string; isImage: boolean }[];
    context?: {
      refType: 'thread' | 'document' | 'note' | 'task' | 'tasklist' | 'folder';
      refId: string;
      shortCode: string;
      label: string;
    }[];
  };
  cwdOverride?: string;
};

/** Where a message or a command went: the thread, and whether sending it started that thread */
export type MessageSent = { threadId: IdOf; started: boolean };

/**
 * What the threads system answers. What it stores is its views (\`be/views.ts\`); a window's writes and commands are
 * asks, answered to the window that made them.
 */
export type ThreadsAsks = {
  CREATE_THREAD: {
    args: {
      topic: string;
      tags?: string[];
      instructions: string;
      linkedThreads?: { id: string; relation: ThreadLinkRelation }[];
      parentThreadId?: string;
    };
    answer: { id: IdOf };
  };
  UPDATE_THREAD_STATUS: { args: { threadId: string; status: string } };
  UPDATE_THREAD_FIELD: { args: { threadId: string; key: string; value: unknown } };
  DELETE_THREAD: { args: { threadId: string } };
  SET_THREAD_PARENT: { args: { childIds: string[]; parentId: string } };
  EXPORT_THREADS: { args: { directory: string }; answer: { filePath: string; threadCount: number } };
  /** Imported with what could not be, unless nothing could, which fails */
  IMPORT_THREADS: { args: { directory: string }; answer: { count: number; errors?: string[] }; refuses: { invalid: {} } };
  /** A thread opened in the chat, and marked visited; one that is gone fails, naming it */
  OPEN_THREAD_CHAT: { args: { threadId: string; restore?: boolean }; refuses: { 'not-found': { threadId: string } } };
  USER_MSG: { args: UserMessage; answer: MessageSent };
  USER_COMMAND: { args: UserCommand; answer: MessageSent };
  /** A thread forked from a message, which every window is told to show */
  FORK_THREAD: {
    args: { messageId: string; threadId?: string; threadTopic?: string };
    answer: { threadId: IdOf };
    refuses: { invalid: {}; 'not-created': {} };
  };
  /** What a window's chat starts from */
  GET_CHAT_START: { answer: ChatStart };
};

/**
 * What the threads system sends every window: a thread to show (one a flow opened, a first message started, or a
 * fork), the streamed reply's feed, and the few notifications a flow sends a window, none of which carries a row.
 */
export type OutgoingThreadsEvents =
  /** Open this thread in the chat, in every window: one a flow opened, a first message or command started, or a fork */
  | { type: 'SHOW_THREAD'; threadId: IdOf; restore?: boolean }
  /**
   * The next characters of a streamed reply, for every window showing that message.
   *
   * **The feed, not the row** (G1). A streamed reply used to reach a window by writing the whole accumulated
   * text to EARS every 80 ms, which is `flushes x final size / 2` bytes — 15 MB for a 40 KB reply over a
   * minute, measured, and quadratic in reply length. The row is still written, on a slower clock and at the
   * end, so a crash loses seconds rather than the reply; what arrives every 80 ms is this, the delta.
   *
   * `at` is the offset the delta starts at, so a window can splice it onto whatever the message's view last
   * gave it and a window that opened mid-stream can tell it has no run to append to — it shows the row until
   * the next durable write catches it up. `done` is the last one: the row is written before it is sent.
   */
  | { type: 'MESSAGE_TEXT_APPENDED'; messageId: IdOf; at: number; text: string; done?: true }
  /**
   * The next characters of a growing block, the same feed for the field that grows rather than changes.
   *
   * `block` names which of the message's blocks the run belongs to, since a message holds several. A
   * block's label, state and re-projected lists are rewrites and travel on the row; this carries growth.
   */
  | { type: 'MESSAGE_BLOCK_TEXT_APPENDED'; messageId: IdOf; blockId: IdOf; at: number; text: string; done?: true }
  // A flow's notifications to every window: what the chat's input offers, and a state flashed beside a thread
  | { type: 'SET_MODE'; mode: string }
  | { type: 'SET_PHASE'; phase: string }
  | { type: 'FLASH_CHAT_STATE'; threadId: string; stateId: string; durationMs?: number };

export interface ThreadsContext {}
