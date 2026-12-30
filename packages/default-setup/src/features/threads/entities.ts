import { bool, choice, entity, id, json, list, nullable, number, optional, relation, type RowOf, text } from '@apackdev/sdk/define';
import type { BlockResponse, MessageReferences, StoredBlock, ToolActivityEntry } from './be/types.ts';

/**
 * The fields a thread declares. Its short code is not one of them: the engine numbers it from the
 * prefix the entity declares, and every row has it
 */
export const Thread = entity(
  {
    topic: text(),
    instructions: text(),
    timestamp: number(),
    lastMessageTimestamp: optional(number()),
    lastVisitedTimestamp: optional(number()),
    status: text(), // Dynamic statuses from settings
    tags: optional(list(text())), // Tag names from settings
    pinned: optional(bool()), // Thread tab should stay pinned in the UI
    archived: optional(bool()), // Thread is archived and hidden from lists
    /** The agent its messages go to, by its id (`agents/be/providers/index.ts`) */
    agent: optional(text()),
    /** Whether the agent is to plan first, changing nothing until the plan is approved */
    plan: optional(bool()),
    /** The agent's turn under way, or the last there was: one still waiting for it to be over is not this one yet */
    turn: optional(id()),
  },
  { shortCode: 'THR' },
);
export type Thread = RowOf<typeof Thread>;

export const Message = entity(
  {
    /** The thread it is said in */
    thread: id(),
    /**
     * Its place among what is said there, the later the higher. One that waits for its turn has none yet, and is shown
     * after all that have one (`be/repository/messages.ts`)
     */
    place: optional(number()),
    /**
     * What the message says. Two indexes read it: the one of its words that `searchMessages` ranks by (`search`), and the
     * one of its letters that `where('text', { contains })` answers from (`substrings`), which has no caller here and is
     * there for the console of the Developer page. Both stay cheap because a reply is appended to, as `MessageText` rows,
     * and written here whole only now and then: until a turn is over they lack what is not here yet
     */
    text: text(),
    sender: choice({ options: ['user', 'assistant', 'system', 'marker'] }),
    timestamp: number(),
    /** When it was answered */
    responseTimestamp: optional(number()),
    blocks: optional(list(json<StoredBlock>())),
    /** What the block that asks for something was answered with */
    blockResponse: optional(json<BlockResponse>()),
    forkable: optional(bool()),
    references: optional(json<MessageReferences>()),
    isCommand: optional(bool()),
    command: optional(text()),
    /** Ephemeral UI state (e.g. 'queued' while waiting behind an active turn). */
    status: optional(nullable(choice({ options: ['queued', 'cancelled'] }))),
    /** When true, collapse to a compact aside after the user responds. */
    autoHide: optional(bool()),
    /** When true, the collapsed aside aligns to the user (right) side. */
    asUser: optional(bool()),
    /** Backend-computed summary text shown when collapsed (e.g. "✓ Approved"). */
    asideText: optional(text()),
    /** Caller-supplied context label for the collapsed aside (overrides auto-derived context). */
    asideContext: optional(text()),
    /** When true, message is hidden because a marker message compacted it. */
    compacted: optional(bool()),
    /** The agent's turn it belongs to: what the user said to start one, and all that one wrote */
    turn: optional(id()),
  },
  {
    indexed: [['thread', 'place']],
    search: ['text'],
    substrings: ['text'],
  },
);
export type Message = RowOf<typeof Message>;

/**
 * One of a message's blocks. It is a row of its own because several write to a message at once: what one of them changes costs
 * that block alone, and leaves the others' as they are. Its place among them is on the link to it (`has_block`).
 *
 * `BlockConfig` is what one is made of, `StoredBlock` what a read answers. That a thread *blocks* another is the relation
 * `blocks`, which has nothing to do with this.
 */
export const Block = entity({
  type: text(),
  props: json<Record<string, unknown>>(),
  /**
   * What went into each tool's use and came of it, by the agent's id of it, once the block has stopped growing. It is
   * beside `props`, since a message is read with those and any of this may be a whole file
   */
  entryDetails: optional(json<Record<string, ToolActivityEntry['details']>>()),
});
export type Block = RowOf<typeof Block>;

/**
 * The next characters of a block's text, and where in it they start. Text that grows is written piece by piece, so that writing
 * it costs its length however often that is; the pieces become part of the block's own `props.content` once it is whole, and
 * now and then before (`be/repository/blocks.ts`).
 */
export const BlockText = entity({
  at: number(),
  text: text(),
});
export type BlockText = RowOf<typeof BlockText>;

/** The same for a message's own text (`be/repository/message-text.ts`), of which a search finds what is part of `Message.text` */
export const MessageText = entity({
  at: number(),
  text: text(),
});
export type MessageText = RowOf<typeof MessageText>;

/** What a tool does, whatever its agent calls it. The window sums up by it what a reply used */
const TOOL_KINDS = ['read', 'write', 'edit', 'search', 'fetch', 'run', 'delegate'] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

/** How a use of a tool stands. One is `denied` that was not allowed, and `stopped` where the user ended the turn first */
const TOOL_STATUSES = ['running', 'ok', 'denied', 'stopped', 'error'] as const;
export type ToolStatus = (typeof TOOL_STATUSES)[number];

/**
 * One use of a tool, in the block that lists them. It is a row while the agent works, because it changes by itself: it starts,
 * and later has gone well or not, with what came of it, which may be a whole file. `entryId` is the agent's id of it, and its
 * place among them is on the link to it (`has_entry`).
 */
export const ToolEntry = entity({
  entryId: text(),
  tool: text(),
  /** Absent where the tool does none of these things */
  kind: optional(choice({ options: TOOL_KINDS })),
  summary: text(),
  status: choice({ options: TOOL_STATUSES }),
  durationMs: optional(number()),
  outputSummary: optional(text()),
  details: optional(json<{ input?: unknown; output?: string; error?: string }>()),
});
export type ToolEntry = RowOf<typeof ToolEntry>;

export const Artifact = entity(
  {
    /** The thread it was made in */
    thread: optional(id()),
    /** Optional display colour, set when the artifact is created. */
    color: optional(text()),
    title: optional(text()),
    /** What its viewer draws, in the shape its `artifactType` names */
    content: json<unknown>(),
    artifactType: text(),
  },
  {
    indexed: [['thread', 'createdAt']],
  },
);
export type Artifact = RowOf<typeof Artifact>;

export const relations = {
  /** A thread's own threads. They are a tree */
  parent_of: relation({ acyclic: true }),
  forked_from: relation(),
  compacts: relation(),
  blocks: relation(),
  has_block: relation(),
  has_text: relation(),
  has_message_text: relation(),
  has_entry: relation(),
  duplicates: relation(),
};
