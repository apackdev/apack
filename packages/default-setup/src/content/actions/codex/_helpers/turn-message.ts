/** The message a turn is writing: what the model says and thinks in it, and its end */

import type { MessageWriters, TurnContext } from './turn-types.ts';

export type TurnMessage = ReturnType<typeof createTurnMessage>;

export function createTurnMessage({ services }: TurnContext, { messageId, writer, toolActivity, thinking }: MessageWriters) {
  let placeholderCleared = false;
  /** Which of the turn's messages, and of its trains of thought, the text so far ends in */
  let sayingIn: string | undefined;
  let thinkingIn: string | undefined;
  /** The messages the app server sent the text of as it was written */
  const streamed = new Set<string>();

  const finaliseThinking = () => {
    if (thinking.isStreaming) thinking.finalise();
  };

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
    services.chat.updateMessageState(messageId, { text: '' });
  };

  const say = (text: string) => {
    clearPlaceholder();
    finaliseThinking();
    writer.push(text);
  };

  /** Text of one of the turn's messages, each set apart from the one before it */
  const sayIn = (itemId: string, text: string) => {
    if (!text) return;
    const isAnother = sayingIn !== undefined && itemId !== sayingIn && writer.text.trim();
    sayingIn = itemId;
    streamed.add(itemId);
    say(isAnother ? `${writer.text.endsWith('\n') ? '\n' : '\n\n'}${text}` : text);
  };

  return {
    toolActivity,
    get text() {
      return writer.text;
    },
    say,
    sayIn,

    think(itemId: string, text: string) {
      clearPlaceholder();
      const isAnother = thinkingIn !== undefined && itemId !== thinkingIn && thinking.hasContent;
      thinkingIn = itemId;
      thinking.push(isAnother ? `\n\n${text}` : text);
    },

    /** One of the turn's messages, whole: a model that does not stream says it here and nowhere before */
    messageSaid(itemId: string, text: string) {
      if (!streamed.has(itemId)) sayIn(itemId, text);
      finaliseThinking();
      writer.flush();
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
      services.chat.updateMessageState(messageId, { forkable: true, ...(!writer.text && { responseTimestamp: Date.now() }) });
    },
  };
}
