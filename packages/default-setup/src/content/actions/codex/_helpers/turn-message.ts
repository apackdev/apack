/** The message a turn is writing: what the model says and thinks in it, and its end */

import type { MessageWriters, TurnContext } from './turn-types.ts';

export type TurnMessage = ReturnType<typeof createTurnMessage>;

export function createTurnMessage({ services }: TurnContext, { messageId, writer, toolActivity, thinking }: MessageWriters) {
  let placeholderCleared = false;
  let activeItemId: string | undefined;

  const finaliseThinking = () => { if (thinking.isStreaming) thinking.finalise(); };

  /**
   * Drops the `Thinking…` placeholder, once, and **only while the reply is still empty**.
   *
   * A write of `text` replaces the field and drops the segments the stream writer has appended to it,
   * while the writer goes on counting from the offset it thinks the row holds — so clearing after any
   * reply text has arrived loses it and puts the rest at an offset the row no longer has.
   */
  const clearPlaceholder = () => {
    if (placeholderCleared || writer.text) return;
    placeholderCleared = true;
    services.chat.updateMessageState(messageId as any, { text: '' });
  };

  const say = (text: string) => {
    clearPlaceholder();
    finaliseThinking();
    writer.push(text);
  };

  return {
    toolActivity,
    get text() { return writer.text; },
    say,

    think(text: string) {
      clearPlaceholder();
      thinking.push(text);
    },

    /** Text of one of the turn's messages, each set apart from the one before it */
    sayIn(itemId: string | undefined, text: string) {
      const isAnother = itemId && activeItemId && itemId !== activeItemId && writer.text.trim();
      if (itemId) activeItemId = itemId;
      say(isAnother ? `${writer.text.endsWith('\n') ? '\n' : '\n\n'}${text}` : text);
    },
    messageSaid() {
      finaliseThinking();
      writer.flush();
      activeItemId = undefined;
    },

    /** What was said so far is before a tool that starts now */
    pauseForTool() {
      finaliseThinking();
      writer.flush();
    },
    pauseForUser() {
      toolActivity.flush();
      finaliseThinking();
    },

    finalise(tools: 'done' | 'error') {
      finaliseThinking();
      // `|| undefined` so an empty buffer reaches the writer's guard as "nothing to say" rather than as an
      // explicit empty reply: a turn that produced no prose would otherwise blank the `Thinking…` placeholder
      writer.finalize(writer.text || undefined);
      toolActivity.finalise(tools);
      services.chat.updateMessageState(messageId as any, { forkable: true } as any);
    },
  };
}
