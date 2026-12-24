import { bool, choice, entity, id, json, list, nullable, number, optional, relation, type RowOf, text } from '@apackdev/sdk/define';
import type { BlockResponse, MessageReferences, StoredBlock, ThreadContext } from './be/types.ts';

/**
 * The fields a thread declares. Its short code is not one of them: the engine numbers it from the
 * prefix the entity declares, and every row has it
 */
export const Thread = entity(
  {
    topic: text(),
    instructions: text(),
    sideTopics: optional(list(text())),
    timestamp: number(),
    lastMessageTimestamp: optional(number()),
    lastVisitedTimestamp: optional(number()),
    status: text(), // Dynamic statuses from settings
    tags: optional(list(text())), // Tag names from settings
    forcedMode: optional(text()), // Forced mode name for this thread
    pinned: optional(bool()), // Thread tab should stay pinned in the UI
    archived: optional(bool()), // Thread is archived and hidden from lists
    chatState: optional(text()), // Chat state indicator (idle, working, paused, error, success)
    context: optional(json<ThreadContext>()), // Free-form per-feature state (e.g. claudeCode.sessionId)
    /** The agent its messages go to, by its id (`agents/be/providers/index.ts`) */
    agent: optional(text()),
    /** Whether the agent is to plan first, changing nothing until the plan is approved */
    plan: optional(bool()),
    /** The agent's turn under way, or the last there was: one still waiting for it to be over is not this one yet */
    turn: optional(id()),
  },
  {
    indexed: ['pinned'],
    shortCode: 'THR',
  },
);
export type Thread = RowOf<typeof Thread>;

export const Message = entity(
  {
    /**
     * What the message says, and **the field both of its indexes read**: the text index `searchMessages`
     * ranks on (`search`), and the trigram index `containing` and `matching` answer from (`substrings`).
     *
     * **The trigram index has no caller in this repo, and is declared on purpose.** It was deleted once for
     * exactly that reason, which cost a measurement to undo, so the reason it is here is here: it is the
     * capability the Developer page's console offers over a message's text, and what a reader would need before it
     * could be written. Keeping it is a decision rather than an oversight
     * (`docs/archive/plans/decisions.md`).
     *
     * It is affordable because a streamed reply is **appended** rather than rewritten: this field is written
     * on folds and when the turn finishes, about eight times a turn instead of thirty, so maintaining both
     * indexes costs ~9ms of a minute-long turn. Under the whole-field writes it replaced, the trigram index
     * alone was ~61% of a turn's write time — so if this field ever goes back to being written whole, that
     * is the figure to re-measure before assuming it is still cheap.
     *
     * A streaming message holds the compacted prefix here and the rest in `MessageText` children, so both
     * indexes are behind by at most one fold until the turn ends.
     */
    text: text(),
    sender: choice({ options: ['user', 'assistant', 'system', 'marker'] }),
    timestamp: number(),
    // Block-based interaction system
    responseTimestamp: optional(number()), // Timestamp when the message was responded to
    blocks: optional(list(json<StoredBlock>())),
    /**
     * Response data for block-based interactions. See the `BlockResponse`
     * union above for the full set of observed shapes. Always narrow
     * before use via a parse helper — the raw field is stored as the
     * exact value the frontend emitted, which may be a primitive
     * (string / string[]) or a tagged object.
     */
    blockResponse: optional(json<BlockResponse>()),
    forkable: optional(bool()),
    references: optional(json<MessageReferences>()),
    isCommand: optional(bool()),
    command: optional(text()),
    /** Ephemeral UI state (e.g. 'queued' while waiting behind an active turn). */
    status: optional(nullable(choice({ options: ['queued', 'cancelled'] }))),
    /** Free-form per-message metadata. Feature-namespaced (e.g. `{ cliUuid: '...' }`). */
    context: optional(json<Record<string, unknown>>()),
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
    indexed: ['status'],
    search: ['text'],
    substrings: ['text'],
  },
);
export type Message = RowOf<typeof Message>;

/**
 * One of a message's blocks, as a row of its own.
 *
 * **A block is a record two writers mutate independently, so it is a row and not a field.** It was a field —
 * `Message.blocks`, the whole array — and an attribute is written whole, so a write to any block carried every
 * other block's bytes. With a thinking block growing through a turn and a tool-activity block written every
 * 250ms, what reached storage was the accumulated thinking text once per tool event: measured at 170x what the
 * turn left behind. The two writers also had to carry each other's block to avoid deleting it, which is the
 * coordination that no longer exists.
 *
 * The position is on the edge rather than here (`has_block`'s `info.index`), being a fact about the membership
 * and not about the block.
 *
 * **Five things in this feature are called a block, and only three are this one.** `BlockConfig` is this
 * row's `type` and `props` as a caller passes them to create one, `StoredBlock` is the same with the row's
 * id as every read hands it back, and `Block` and `has_block` are this entity and its edge. The `BLOCKS`
 * relation kind is unrelated — one *thread* blocking
 * another — and `blockResponse` is what the user sent back from an interactive block. Nothing may be
 * find-and-replaced across them.
 */
export const Block = entity(
  {
    type: text(),
    props: json<Record<string, unknown>>(),
  },
  {
    indexed: ['type'],
  },
);
export type Block = RowOf<typeof Block>;

/**
 * The next characters of a growing block's text, from the offset they start at.
 *
 * **The store's half of the shape the feed already sends.** A streamed block's text goes to the windows as
 * `(at, text)` and used to be *stored* whole, so every durable write re-wrote all of it and what reached
 * storage grew with the turn — 47.9x what the turn left behind, after a block became a row. A segment is
 * written once and never rewritten, so the text costs what the text is.
 *
 * `at` is absolute, so a segment is read by the same rule the window splices by: the text so far wins up to
 * `at` and the segment continues from there. The block's own `props.content` is the compacted prefix, and a
 * read is that followed by its segments in offset order.
 *
 * Segments are a turn's working state, not the record: `compactBlockText` folds them into `props.content`
 * when there are enough of them to read and again when the block finishes, so a finished block is exactly
 * what it was before this existed and costs nothing extra to read.
 */
export const BlockText = entity({
  at: number(),
  text: text(),
});
export type BlockText = RowOf<typeof BlockText>;

/**
 * The next characters of a message's own text, from the offset they start at.
 *
 * **The last growing thing in a turn that was stored whole.** A message's `text` is one attribute, so
 * every durable commit rewrote the whole reply and the cost grew with the turn — the shape `BlockText`
 * removed for a block's text and `ToolEntry` for its tool calls. This is the same move for the message,
 * and it is what lets the row's commit rate join the blocks' instead of being eight times slower to
 * afford the rewrite.
 *
 * `Message.text` stays the authoritative field — it is the one the text index reads — holding the
 * compacted prefix, with these carrying the tail. So `.search` is behind by at most one fold for a message
 * still streaming, where it used to be behind by one commit; a finished message is indexed whole.
 */
export const MessageText = entity({
  at: number(),
  text: text(),
});
export type MessageText = RowOf<typeof MessageText>;

/**
 * One tool call as the activity block lists it, as a row of its own.
 *
 * **An entry is patched, not appended to** — `running` to `ok`, `denied` or `error`, with its output
 * filled in when the tool answers — so it is an independently-mutating record, which is a row for the
 * same reason a block is one. It was a member of the block's `props.entries`, and an attribute is written
 * whole, so every later flush rewrote every entry: `details.output` holds the untruncated tool result, so
 * one read of a large file was written again once per subsequent tool event.
 *
 * `entryId` is the CLI's `tool_use_id`, which is what a patch arrives by and what the writer de-dupes on;
 * `id` is the engine's. The position is on the edge (`has_entry`'s `info.index`), as a block's is.
 *
 * The block keeps what is about the block — its label, state and artifact — and a read assembles these
 * into the `entries` its component draws.
 */
export const ToolEntry = entity({
  entryId: text(),
  tool: text(),
  summary: text(),
  status: choice({ options: ['running', 'ok', 'denied', 'error'] }),
  durationMs: optional(number()),
  outputSummary: optional(text()),
  details: optional(json<{ input?: unknown; output?: string; error?: string }>()),
});
export type ToolEntry = RowOf<typeof ToolEntry>;

export const Artifact = entity({
  /** Optional display colour, set when the artifact is created. */
  color: optional(text()),
  title: optional(text()),
  /** What its viewer draws, in the shape its `artifactType` names */
  content: json<unknown>(),
  artifactType: text(),
});
export type Artifact = RowOf<typeof Artifact>;

export const relations = {
  /** A thread's messages, and from each of them back to its thread */
  contains: relation(),
  has: relation(),
  relates_to: relation(),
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

export const roles = ['assistant_birth'] as const;
