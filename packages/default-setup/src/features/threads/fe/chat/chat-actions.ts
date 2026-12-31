// What a person does in the chat, asked of the agents. What was not done is told to them here, and each answers how it
// went, for what the screen does next.
import { notify } from '@apackdev/sdk/fe';
import type { IdOf } from '@apackdev/sdk/define';
import { ask, sendToSurface, tell } from '#generated/events.ts';
import type { MessageReferences } from '../../be/types.ts';
import type { Choice, Where } from '#features/agents/be/agents.ts';

export interface Said {
  /** The message, or what follows the name of a slash command */
  text: string;
  /** The slash command it is, by its name */
  command?: string;
  /** The mode that its agent goes into for it, by its id */
  mode?: string;
  references?: MessageReferences;
}

/** Says something to an agent, in a thread or in one that is started with it */
export async function say(where: Where, { text, command, mode, references }: Said) {
  const outcome = await told(
    "Couldn't send the message",
    command === undefined
      ? ask('agents', 'send', { ...where, ...(mode && { mode }), text, references })
      : ask('agents', 'slash', { ...where, name: command, text, references }),
  );
  if (outcome.ok && outcome.value.started) open(outcome.value.threadId);
  return outcome;
}

export const stop = (threadId: IdOf) => told("Couldn't stop the agent", ask('agents', 'stop', { threadId }));

/** Takes back a message that waits for the turn before it */
export const unqueue = (messageId: IdOf) => told("Couldn't cancel the message", ask('agents', 'unqueue', { messageId }));

/** Sets the agent a thread's next message goes to, or how that one works */
export const choose = (threadId: IdOf, choice: Choice) =>
  told("Couldn't save your choice", ask('agents', 'choose', { threadId, ...choice }));

/** Takes the thread back to before a message, and with `restoreFiles` the files that were changed since */
export const revert = (threadId: IdOf, messageId: IdOf, restoreFiles: boolean) =>
  told("Couldn't revert the conversation", ask('agents', 'revert', { threadId, messageId, restoreFiles }));

/** Has the conversation from a message on summed up */
export const summarize = (threadId: IdOf, messageId: IdOf) =>
  told("Couldn't summarize the conversation", ask('agents', 'summarize', { threadId, messageId }));

/** Goes on from a message in a thread of its own, which is opened */
export async function fork(threadId: IdOf, messageId: IdOf) {
  const outcome = await told("Couldn't fork the conversation", ask('agents', 'fork', { threadId, messageId }));
  if (outcome.ok) open(outcome.value.threadId);
}

/** Takes a message that no agent was given out of its thread */
export const dismiss = (messageId: IdOf) => tell('threads', { type: 'DELETE_MESSAGE', messageId });

/** Hides the messages a summary stands for, or shows them again */
export const setCompacted = (markerId: IdOf, compacted: boolean) => tell('threads', { type: 'TOGGLE_COMPACTED', markerId, compacted });

/** Opens a thread the user started here */
const open = (threadId: IdOf) => sendToSurface('threads', { type: 'OPEN_THREAD_CHAT', threadId });

/** How it went, once the user was told why it was not done */
async function told<How extends { ok: true } | { ok: false; failure: { message: string } }>(
  title: string,
  asked: Promise<How>,
): Promise<How> {
  const how = await asked;
  if (!how.ok) notify({ kind: 'error', title, text: how.failure.message });
  return how;
}
