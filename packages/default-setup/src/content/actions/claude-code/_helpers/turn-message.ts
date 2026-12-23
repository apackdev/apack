/**
 * The message a turn is writing. A turn has one at a time: after it stops to ask the user something, it goes on in a
 * new one below their answer.
 *
 * The turn owns the message's writers and `release` finalises them, called from the consumer's one `finally`, so every
 * way out of the stream ends with the message complete. A writer left unfinalised leaves a tail up to a commit old,
 * and a timer that writes the row again later with no `responseTimestamp`. The explicit finalise calls elsewhere pass
 * text `release` cannot know (a warning, a result's text), and every writer's finalise is idempotent.
 */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { KnownStreamLine } from '#features/code/be/services/claude-code/types.ts';
import type { Message } from '../../../../features/threads/entities.ts';
import type { MessageWriters } from './turn-types.ts';
import { createStreamWriter } from './stream-writer.ts';
import { createToolActivityWriter } from './tool-activity-writer.ts';
import { createThinkingWriter } from './thinking-writer.ts';

export type TurnMessage = ReturnType<typeof createTurnMessage>;

export function createTurnMessage(services: Services, threadId: EntityId, first: MessageWriters) {
  let current = first;
  /** Whether the CLI gave the current message an id, which is what a fork or a revert names it by */
  let hasCliUuid = false;
  /** Set once the user is asked something: the phase the turn goes on in, in a message of its own */
  let next: { phase?: string } | undefined;
  let released = false;

  const update = (state: Partial<Pick<Message, 'text' | 'context' | 'forkable' | 'responseTimestamp'>>) =>
    services.chat.updateMessageState(current.messageId, state);

  const finaliseThinking = () => {
    if (current.thinking.isStreaming) current.thinking.finalise();
  };
  const hasToolErrors = () => current.toolActivity.entries.some((e) => e.status === 'error');
  const finaliseTools = () => current.toolActivity.finalise(hasToolErrors() ? 'error' : 'done');

  /** Finalises the current message, and goes on in a new "Thinking…" placeholder */
  function goOnInNewMessage(phase?: string) {
    current.writer.finalize(current.writer.text);
    current.thinking.end();
    update({ forkable: hasCliUuid });
    finaliseTools();

    const messageId = services.chat.sendBlockMessage({ threadId, text: 'Thinking…', blocks: [], forkable: false }).messageId;
    services.logger.debug('message split', { previousId: current.messageId, nextId: messageId });
    current = {
      messageId,
      writer: createStreamWriter(services, messageId),
      toolActivity: createToolActivityWriter(services, messageId, { phase }),
      thinking: createThinkingWriter(services, messageId),
    };
    hasCliUuid = false;
  }

  return {
    get writer() {
      return current.writer;
    },
    get toolActivity() {
      return current.toolActivity;
    },
    get thinking() {
      return current.thinking;
    },
    finaliseThinking,
    finaliseTools,
    hasToolErrors,

    /** Keeps the CLI's id for the message, so revert can use --resume-session-at */
    keepCliUuid(uuid: string) {
      update({ context: { cliUuid: uuid } });
      hasCliUuid = true;
    },

    /**
     * Empties the "Thinking…" placeholder, so only the thinking block shows and not redundant text below it.
     *
     * **Only while the reply is still empty.** A write of `text` replaces the field and drops the segments the stream
     * writer has appended to it, and the writer goes on counting from the offset it thinks the row holds, so clearing
     * after any reply text has arrived loses it and puts the rest at an offset the row no longer has. Thinking precedes
     * text within a message, so this guards against an ordering rather than a case anyone has seen.
     */
    clearPlaceholder() {
      if (!current.thinking.hasContent && !current.writer.text) update({ text: '' });
    },

    /** Stops the message for the user's answer: what the CLI says after it goes in a message of its own */
    pauseForUser() {
      current.writer.flush();
      finaliseThinking();
      current.toolActivity.finalise('done');
    },
    goOnAfterUser(phase?: string) {
      next = { phase };
    },

    /**
     * Starts the message after the user's answer, once the CLI starts one of its own: the tool results and text deltas
     * that may arrive between the answer and that belong to the message before.
     */
    startNextIfDue(line: KnownStreamLine) {
      if (!next) return;
      if (line.type !== 'assistant' && !(line.type === 'stream_event' && line.event.type === 'message_start')) return;
      const { phase } = next;
      next = undefined;
      goOnInNewMessage(phase);
    },

    markForkable() {
      update({ forkable: hasCliUuid });
    },
    /** Completes the message with the text it has */
    complete() {
      update({ responseTimestamp: Date.now(), forkable: hasCliUuid });
    },

    /** Finalises whatever the turn is still holding, once */
    release() {
      if (released) return;
      released = true;
      // One `try` each, because they are three independent releases: a throw in one must neither skip the others nor
      // replace whatever ended the turn
      for (const finalise of [() => current.thinking.end(), finaliseTools, () => current.writer.finalize()]) {
        try {
          finalise();
        } catch (error) {
          services.logger.warn("releasing one of the turn's writers failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    },
  };
}
