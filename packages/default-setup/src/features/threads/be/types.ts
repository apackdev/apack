import type { PackShapes } from '#generated/ears.ts';
import type { IdOf, Held } from '@apackdev/sdk/define';
import type { Turn } from '#features/agents/entities.ts';

import type { Message, ToolKind, ToolStatus } from '../entities.ts';
import type { settings } from '../settings.ts';

/** A block of a message as it is made: its kind, by which the window knows what draws it, and what that is given */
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

/** A tool an agent used, as the reply shows it */
export interface ToolActivityEntry {
  /** What the agent calls this use of it */
  id: string;
  /** The tool, as the agent calls it, and what it does, where that is one of the things most do */
  tool: string;
  kind?: ToolKind;
  /** What it was given, in a line: a file's path, a command */
  summary: string;
  status: ToolStatus;
  /** How long it took, or has taken so far, where the agent says so */
  durationMs?: number;
  /** What came of it, in a line, where the agent says so: "3 matches" */
  outputSummary?: string;
  /** All it was given and gave back, which is read once somebody opens it */
  details?: { input?: unknown; output?: string; error?: string };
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

export interface ContextReference {
  /** What it is: a `thread`, a `page`, or what another pack calls a thing of its own */
  refType: string;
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
 * What a block that asks for something is answered with, as it gives it: it holds no more than what was given, and no
 * name of its shape. Who reads one asks which it is, and a block of a new kind adds its own here.
 */
export type BlockResponse =
  /** A yes or a no, or one of the options that were given, which add what they mean */
  | { approved: boolean; reason?: string; decision?: string }
  /** It was not answered, and is not to be */
  | { cancelled: true }
  /** A text, or the one choice of a list */
  | string
  /** The choices of a list that takes several, by their ids */
  | string[]
  /** A folder or a file that stood beside toggles, and by which type of block it was given */
  | { path: string | string[]; toggles: Record<string, boolean>; _source?: string }
  /** The answers to questions, by the id of each */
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

/** The kinds a thread links to another thread with */
export const ThreadRelations = ['parent_of', 'blocks', 'duplicates'] as const;
export type ThreadRelation = (typeof ThreadRelations)[number];
/**
 * A link as the link form names it, from the thread it is on: a kind it links out with, or `blocked by`, the other
 * thread's `blocks` link to it. A block is stored one way only, so a loop of blocks is one walk of one kind
 */
export type ThreadLinkRelation = ThreadRelation | 'blocked by';

/** A thread to link to, and how */
export interface ThreadLink {
  relation: ThreadLinkRelation;
  id: IdOf;
}

/** A thread that another one links to, as a list of them shows it */
export type LinkedThread = { relation: ThreadLinkRelation } & Pick<ThreadEntity, 'id' | 'shortCode' | 'topic' | 'status' | 'timestamp'>;

/** What a thread is made of. Without a status it gets the first there is */
export type ThreadCreateData = Pick<ThreadEntity, 'topic' | 'instructions'>
  & Partial<Pick<ThreadEntity, 'status' | 'tags' | 'pinned'>> & { linkedThreads?: readonly ThreadLink[] };

/** A thread as a read gives it back: its declared fields and its short code */
export type ThreadEntity = PackShapes['Thread'];

/** What goes on in a thread, by the ids the settings give a name and a colour to (`chatStates`) */
export type ChatState = 'idle' | 'working' | 'paused' | 'error' | 'success';

/** What the chat shows of the turn its agent takes, or took last */
export type ChatTurn = Pick<Turn, 'id' | 'state' | 'reply' | 'compacts' | 'compactsFrom' | 'delay'>;

/** A message as it is shown */
export type ShownMessage = Message & {
  /** What its turn took, where it is the last of one that is over */
  took?: Pick<Turn, 'usage' | 'cost' | 'startedAt' | 'endedAt'>;
  /** Of a summary: whether the messages it stands for are shown as well */
  isOpen?: boolean;
};

/** A thread as the chat shows it, but for its messages */
export type AgentThreadData = {
  id?: ThreadEntity['id'];
  shortCode?: ThreadEntity['shortCode'];
  topic: ThreadEntity['topic'];
  instructions: ThreadEntity['instructions'];
  status: ThreadEntity['status'];
  timestamp: ThreadEntity['timestamp'];
  pinned?: boolean;
  chatState: ChatState;
  /** The agent its messages go to, and whether that one plans first; absent while no message was sent */
  agent?: string;
  plan?: boolean;
  turn?: ChatTurn;
  /** The folder its agent works in, once it does */
  cwd?: string;
  /** It has none yet, for its user is to choose it */
  asksFolder?: boolean;
};

/**
 * The `chat` view: a thread and which messages the page has, in the order they are shown, the queued ones last. What
 * each says is a `message` view of its own, so that text streaming into one runs that view again and not this one.
 */
export type ChatPage = AgentThreadData & {
  id: ThreadEntity['id'];
  messageIds: IdOf[];
  /** Whether messages older than the page's first exist */
  hasMore: boolean;
};

/** A thread as its own page shows it: what it says of itself, its links, and the ids of its messages (the `detail` view) */
export type ThreadDetailView = Pick<
  ThreadEntity,
  'id' | 'topic' | 'instructions' | 'status' | 'tags' | 'pinned' | 'archived' | 'shortCode' | 'timestamp' | 'lastMessageTimestamp'
> & {
  linkedThreads: LinkedThread[];
  messageIds: IdOf[];
};

/** What a window's chat starts from: the thread to open where the window has none of its own, and the settings */
export type ChatStart = {
  currentThreadId: ThreadEntity['id'] | null;
  /** The threads feature's settings now; each change after reaches the surface as `FEATURE_SETTINGS_UPDATED` */
  settings: ThreadsSettings;
};

export type ArtifactType = string;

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

/** What came of asking to take a turn back: that it is, which files the user is asked about first, or why it could not be */
export type TurnTakenBack =
  | { outcome: 'done' }
  /** They may hold the user's own work: they were changed again `since` the turn ended, or by others `during` it */
  | { outcome: 'asked'; since: string[]; during: string[] }
  | { outcome: 'failed'; why: string };

/** What a diff's artifact holds */
export interface DiffArtifactContent {
  files: Array<{
    path: string;
    /** What changed in it, as a unified diff */
    patch: string;
    added: number;
    removed: number;
    changeType: 'added' | 'modified' | 'deleted' | 'renamed';
  }>;
  /** All of them in a line: "12 files, +420 -87" */
  summary: string;
  /** For an agent's turn, what it changed, and what came of asking to take it back last */
  turn?: AgentTurnChanges & { taken?: TurnTakenBack };
}

/** What became of a plan: a draft until the user has answered it */
export type PlanStatus = 'draft' | 'approved' | 'in-progress' | 'completed' | 'rejected';

/** What a plan's artifact holds */
export interface PlanArtifactContent {
  /** The plan, as Markdown */
  notes: string;
  status: PlanStatus;
  /** The branch that was checked out as it was made, and the number of that one's pull request */
  branch?: string;
  prNumber?: string;
}

export type ThreadsSettings = Held<typeof settings>;
export type QuickPrompt = ThreadsSettings['chat']['quickPrompts'][number];
export type ThreadStatusOption = ThreadsSettings['statuses'][number];
export type ThreadTagOption = ThreadsSettings['tags'][number];
/** The name and the colour of what goes on in a thread */
export type ChatStateConfig = ThreadsSettings['chatStates'][number];

/**
 * A message a search of the threads matched: where it is, and a window of what it says, in one line, around the first
 * match, with each match's place in the window, start and end in UTF-16 units, as a string's indexes count them
 */
export interface MessageSearchResult {
  messageId: string;
  threadId: string;
  topic: string;
  sender: Message['sender'];
  timestamp: number;
  snippet: string;
  marks: Array<[start: number, end: number]>;
  /** Whether the window starts after the line does, or ends before it */
  clippedStart: boolean;
  clippedEnd: boolean;
}

export type IncomingThreadsEvents =
  /** A window shows it, in place of the one that was `left`, which was looked at until now */
  | { type: 'VIEW_THREAD'; threadId: string; left?: string }
  | { type: 'INTERACTIVE_MSG_RESPONSE'; messageId: string; threadId: string; response: BlockResponse }
  | { type: 'TOGGLE_COMPACTED'; markerId: string; compacted: boolean }
  | { type: 'DELETE_MESSAGE'; messageId: string };

/**
 * What the threads system answers. What it stores is its views (`be/views.ts`); a window's writes and commands are
 * asks, answered to the window that made them.
 */
export type ThreadsAsks = {
  /** What a window's chat starts from */
  GET_CHAT_START: { answer: ChatStart };
};

/**
 * The next characters of a message, or of the block of it that `blockId` names. A window puts them after the text the
 * row had when it was read last, from `at` on: the row itself is written less often than text comes in. The last ones
 * come with `done`, after the row was written with all of it.
 */
export interface StreamedText {
  messageId: IdOf;
  blockId?: IdOf;
  at: number;
  text: string;
  done?: true;
}

/** What the threads system sends every window. What it stores they read by its views */
export type OutgoingThreadsEvents =
  /** Shows a thread in the chat that nobody asked for in a window: one that a flow opened or started */
  { type: 'SHOW_THREAD'; threadId: IdOf } | ({ type: 'MESSAGE_TEXT_APPENDED' } & StreamedText);

export interface ThreadsContext {}
