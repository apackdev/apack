import { watch } from 'vue';
import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { IdOf } from '@apackdev/sdk/define';
import type { MessageReferences, ShownMessage } from '../../../be/types.ts';
import type { NewChat } from '../../state/active-chat.ts';
import * as actions from '../chat-actions.ts';

/** Something that is said, whose images may still be uploading */
export interface Written extends Omit<actions.Said, 'references'> {
  references?: Promise<MessageReferences | undefined>;
}

/**
 * Says things in the chat that is open, in the order they were written. Each waits for the one before: an image takes a
 * while to upload, and the first message of a chat starts the thread that the second one is said in.
 */
export function useSaying(threadId: () => IdOf | undefined, newChat: () => NewChat) {
  /** Where a chat that has not started is said to be: in the thread that its first message starts */
  let started: { threadId?: IdOf } = {};
  let last: Promise<unknown> = Promise.resolve();
  const startAnew = () => {
    started = {};
  };
  watch(threadId, startAnew);

  /** Answers whether it was said. Why it was not, the user was told */
  function say(written: Written): Promise<boolean> {
    const open = threadId();
    const sent = sayAfter(last, written, open ? { threadId: open } : started, newChat());
    last = sent;
    return sent;
  }

  /** The messages that are being said again: another press on one of them doesn't say it twice */
  const again = new Set<IdOf>();
  /** Says a message again that no agent was given. It goes only once that was taken: its words are nowhere else */
  async function sayAgain({ id, text, references }: ShownMessage): Promise<void> {
    if (again.has(id)) return;
    again.add(id);
    if (await say({ text, references: Promise.resolve(references) })) actions.dismiss(id);
    again.delete(id);
  }

  return {
    say,
    sayAgain,
    /** What is said from here on is said in another new chat */
    startAnew,
  };
}

async function sayAfter(
  before: Promise<unknown>,
  { text, command, references }: Written,
  place: { threadId?: IdOf },
  newChat: NewChat,
): Promise<boolean> {
  try {
    const [uploaded] = await Promise.all([references, before]);
    const where = place.threadId ? { threadId: place.threadId } : newChat;
    const outcome = await actions.say(where, { text, command, references: uploaded });
    if (outcome.ok) place.threadId = outcome.value.threadId;
    return outcome.ok;
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't send the message", text: errorMessage(error) });
    return false;
  }
}
