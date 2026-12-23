// A streamed reply's text is appended to child rows and folded into `Message.text` when the turn ends.
// What these hold is the consequence that is not obvious: `Message.text` is the field the text index
// reads, so a tail still in segments is a tail no search finds — and a turn can end without folding.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { threadCommands, chatCommands, chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

const thread = () => threadCommands.create({ topic: 'Turn', instructions: '' }).id as IdOf;

/**
 * A message whose text is a prefix on the row and the rest in segments, as a streaming turn leaves it.
 *
 * `addMessage` trims, so the seam must not fall on a space — the offset is into what the row holds. In the
 * real flow this cannot bite: the writer's offsets are its own buffer's and it appends from 0, splicing
 * over the `Thinking…` placeholder.
 */
function streaming(threadId: IdOf, prefix: string, tail: string) {
  const { id } = chatCommands.addMessage({ threadId, text: prefix, sender: 'assistant', skipRelink: true });
  chatCommands.appendMessageText({ messageId: id, at: prefix.length, text: tail });
  return id;
}

describe('a message whose text is still arriving', () => {
  it('reads as the whole text, prefix and segments together', async () => {
    await startApp({ systems: ['threads'] });
    const id = streaming(thread(), 'the first half', ' and the second');

    expect(chatQueries.messageById(id)?.text).toBe('the first half and the second');
  });

  /**
   * **The behaviour change this introduces, stated as a test rather than a comment.**
   *
   * `.search` reads `Message.text`, which holds the prefix, so a term only in the tail is not found until
   * a fold. Before this, the row was rewritten whole on every commit, so search was behind by one commit
   * instead of one fold.
   */
  it('is searchable by its prefix, and by its tail once folded', async () => {
    await startApp({ systems: ['threads'] });
    const threadId = thread();
    const id = streaming(threadId, 'alpha beginning', ' omega ending');

    const found = (text: string) => chatQueries.searchMessages(text).map((hit) => hit.messageId);
    expect(found('alpha')).toContain(id);
    expect(found('omega')).not.toContain(id);

    chatCommands.foldMessageText({ messageId: id });

    expect(found('omega')).toContain(id);
    expect(query.ids(id).outEdges('has_message_text', 'MessageText')).toEqual([]);
  });

  /**
   * The repair for the one exit a turn's owner cannot cover: the process ending mid-turn. Nothing streams
   * at boot, so a message holding segments then was left unfolded — the marker, in place of a status.
   */
  it('is folded at boot when a turn ended without folding', async () => {
    await startApp({ systems: ['threads'] });
    const id = streaming(thread(), 'cut', ' short');

    expect(chatCommands.foldStrandedMessageText()).toBe(1);

    expect(query.ids(id).pickOne(['text'] as const)?.text).toBe('cut short');
    // And nothing to fold the second time
    expect(chatCommands.foldStrandedMessageText()).toBe(0);
  });

  /**
   * **A write of `text` replaces the field and drops the segments**, which is correct — the value being
   * written is the whole of what the message says — and it is why a caller that writes `text` mid-turn has
   * to care.
   *
   * The placeholder clear in both stream consumers is that caller: it writes `text: ''` on the first
   * thinking delta, and is guarded on the reply still being empty, because clearing after the writer has
   * appended would lose what it appended *and* leave it counting from an offset the row no longer has.
   * Whole-field writes healed that by rewriting everything; appends do not.
   */
  it('loses its segments to a write of the whole text, which is why a mid-turn writer guards', async () => {
    await startApp({ systems: ['threads'] });
    const id = streaming(thread(), 'first', ' second');
    expect(chatQueries.messageById(id)?.text).toBe('first second');

    chatCommands.updateMessageState({ messageId: id, updates: { text: '' } });

    expect(chatQueries.messageById(id)?.text).toBe('');
    expect(query('MessageText').ids()).toEqual([]);
  });

  /** A segment is a turn's working state and never the user's, so it goes with the message */
  it('loses its segments when its thread is deleted', async () => {
    await startApp({ systems: ['threads'] });
    const threadId = thread();
    streaming(threadId, 'going', ' away');
    expect(query('MessageText').ids()).toHaveLength(1);

    threadCommands.delete(threadId);

    expect(query('MessageText').ids()).toEqual([]);
  });
});
