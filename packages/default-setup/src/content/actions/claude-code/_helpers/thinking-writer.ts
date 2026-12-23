/**
 * Throttled writer for the `thinking` block on a streaming chat message.
 *
 * Claude Code's extended thinking emits `thinking_delta` events as the model
 * reasons. This writer accumulates the thinking text and pushes a single
 * `thinking` block via `updateMessageState({ blocks })`.
 *
 * **It owns its block's row for the whole turn.** A block is an entity, so this writer writes the `thinking`
 * row and the tool-activity writer writes its own; neither carries the other's and neither has to stop. It
 * holds the row's id from the first write, so every flush after it is one row by id.
 *
 * **And the text is appended rather than rewritten.** Growth goes to the row as a segment from the offset it
 * starts at — the same `(at, text)` the feed sends the windows — so the interval decides how often the turn
 * commits rather than how much of it is written again.
 *
 * **A model thinks in stretches**: it thinks, uses a tool or says something, and thinks again. `finalise` closes a
 * stretch and the next `push` opens another, set apart in the same block, whose label goes on saying it is done. The
 * whole block is written when it appears, when its first stretch closes and, by `end`, when the message is over, so how
 * many stretches there are does not decide how often its text is written again.
 */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { ThinkingBlockProps } from './thinking-types.ts';
import { formatDuration } from './duration.ts';
import { ROW_INTERVAL_MS } from './row-interval.ts';

export interface ThinkingWriterOptions {
  /** Minimum ms between durable `updateMessageState` calls. Default {@link ROW_INTERVAL_MS}. */
  intervalMs?: number;
}

export interface ThinkingWriter {
  push(text: string): void;
  flush(): void;
  /** Closes the stretch of thinking that is open, if one is */
  finalise(): void;
  /** Closes it for good, with the time all of them took */
  end(): void;
  buildBlock(): { type: string; props: ThinkingBlockProps } | null;
  readonly hasContent: boolean;
  readonly isStreaming: boolean;
}

export function createThinkingWriter(services: Services, messageId: EntityId, opts: ThinkingWriterOptions = {}): ThinkingWriter {
  const intervalMs = opts.intervalMs ?? ROW_INTERVAL_MS;
  let buffer = '';
  /** When the stretch that is open began, while one is */
  let openedAt: number | undefined;
  let thoughtForMs = 0;
  /** The time the row's label gives, once it says the thinking is done */
  let labelledMs: number | undefined;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFlushAt = 0;
  /** How much of `buffer` the windows have been sent. The feed's offsets are contiguous from 0 */
  let fedUpTo = 0;
  /** The block's own row, from the first durable write; a run can only splice onto a block the row holds */
  let blockId: EntityId | undefined;
  /** How much of `buffer` the row holds, as its own text plus the segments appended to it */
  let rowUpTo = 0;

  /**
   * Sends the characters the windows have not been sent — the block's half of G1's feed.
   *
   * **A run can only splice onto a block the row already holds**, since a window matches a run to a block
   * by that row's id and ignores one it cannot see. So nothing is fed before the first durable write, and
   * that write is immediate rather than on the interval: a block appearing is a discrete change the user is
   * waiting for, where its growth is not. It is also what makes the id available to name here.
   *
   * The buffer here only ever grows, so there is no rewrite this channel could be asked to carry.
   */
  function feed(): void {
    if (!blockId || fedUpTo >= buffer.length) return;
    const at = fedUpTo;
    const text = buffer.slice(at);
    fedUpTo = buffer.length;
    services.chat.streamMessageBlockText({ messageId, blockId, at, text });
  }

  function buildLabel(): string {
    return openedAt === undefined ? `Thought for ${formatDuration(thoughtForMs)}` : 'Thinking';
  }

  function buildBlock(): { type: string; props: ThinkingBlockProps } | null {
    if (!buffer) return null;
    return {
      type: 'thinking',
      props: { content: buffer, label: buildLabel(), state: openedAt === undefined ? 'done' : 'streaming', defaultOpen: false },
    };
  }

  /**
   * Commits what has grown since the last flush.
   *
   * **Growth is appended; everything else is a write of the block.** A segment is written once and never
   * rewritten, which is what stops a turn's cost growing with it — writing the whole block on every flush
   * cost 47.9x the text the turn left behind. A write of the block is for what is not growth: the block
   * appearing, and the label and state changing when it finishes, which are rewrites no append can carry.
   * That write also replaces the text, so it is what folds the segments back in.
   */
  function writeNow({ whole = false } = {}): void {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (!buffer) return;

    if (blockId && !whole) {
      if (buffer.length > rowUpTo) {
        services.chat.appendMessageBlockText(blockId, rowUpTo, buffer.slice(rowUpTo));
        rowUpTo = buffer.length;
      }
    } else {
      const block = buildBlock();
      if (block) {
        blockId = services.chat.updateMessageBlock(messageId, { type: block.type, props: { ...block.props } }, blockId);
        rowUpTo = buffer.length;
      }
    }
    // The row now holds everything the buffer does, so nothing up to here is the feed's to send
    fedUpTo = buffer.length;
    lastFlushAt = Date.now();
  }

  /** The durable write's clock. The feed has none: growth goes out as it arrives. */
  function schedule(): void {
    if (pendingTimer) return;
    const since = Date.now() - lastFlushAt;
    const delay = Math.max(0, intervalMs - since);
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      writeNow();
    }, delay);
  }

  /** Closes the stretch that is open, if one is, writing the whole block when its label has yet to say it is done */
  function close(): void {
    if (openedAt === undefined) return;
    thoughtForMs += Date.now() - openedAt;
    openedAt = undefined;
    // The row first, then the run is dropped. A window drops its run on `done` and falls back to the
    // row, so the row has to hold it all by then — the text feed's contract, for the same reason. The
    // label and state change here too, which are rewrites and only the row can carry them
    // No compaction after it: the write above carries the whole text, and a whole-block write is what
    // folds the segments in. Asking for one as well wrote the text twice
    const whole = labelledMs === undefined;
    if (whole) labelledMs = thoughtForMs;
    writeNow({ whole });
    if (blockId) {
      services.chat.streamMessageBlockText({ messageId, blockId, at: 0, text: '', done: true });
    }
  }

  return {
    get hasContent() {
      return buffer.length > 0;
    },
    get isStreaming() {
      return openedAt !== undefined;
    },

    push(text: string): void {
      if (!text) return;
      if (openedAt === undefined) {
        openedAt = Date.now();
        if (buffer && !buffer.endsWith('\n') && !text.startsWith('\n')) buffer += '\n\n';
      }
      buffer += text;
      // The first content is the block appearing, which is written at once; everything after it is growth,
      // which the feed carries while the row collects it on the durable interval
      if (!blockId) {
        writeNow();
        return;
      }
      feed();
      schedule();
    },

    flush(): void {
      writeNow();
    },

    finalise: close,

    end(): void {
      close();
      if (labelledMs === thoughtForMs || labelledMs === undefined) return;
      labelledMs = thoughtForMs;
      writeNow({ whole: true });
    },

    buildBlock,
  };
}
