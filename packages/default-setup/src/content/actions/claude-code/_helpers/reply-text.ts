/** What the model says and thinks, gathered into the turn's message as it streams */

import type { TurnMessage } from './turn-message.ts';

/** An event of the model's own stream, which the CLI passes on as it came */
interface StreamedEvent {
  type?: string;
  content_block?: { type?: string };
  delta?: { type?: string; thinking?: unknown; text?: unknown };
}

/** A piece of the CLI's streamed output (`stream_event`) */
export function readStreamedText(message: TurnMessage, event: StreamedEvent): void {
  // A text block that starts after text was said is another stretch of it, which nothing else would set apart
  if (event?.type === 'content_block_start' && event.content_block?.type === 'text' && message.writer.text) {
    message.writer.push('\n');
  }

  const delta = event?.delta;
  if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
    message.clearPlaceholder();
    message.thinking.push(delta.thinking);
  } else if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
    message.finaliseThinking();
    message.writer.push(delta.text);
  }
}

/**
 * A `text` block of a whole assistant message. Some turns deliver their prose this way instead of streaming it (after
 * --resume-session-at / --fork-session, and on tool-only-then-text turns); where it was streamed, this is the same text.
 */
export function readWholeText(message: TurnMessage, block: { text?: unknown }): void {
  if (typeof block.text === 'string' && block.text.length > 0 && !message.writer.text) message.writer.push(block.text);
}
