// A slash command: what the user types in a chat for the app or the agent's program to do, and not for the agent to read.
// The thread keeps it, and what is said of it below: no agent is told of either (`said.ts`).
//
// The flows hear of each of them. One that no agent has is a flow's to carry out.
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { reportError } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { broadcast, emitFlowEvent, sendToWindow } from '#generated/events.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import { asTyped } from '#features/threads/one-line.ts';
import { placeFor, type Place, type Sent, type Where } from './agents.ts';
import { providerOf } from './providers/index.ts';
import { sessionById } from './repository.ts';
import { modeNow } from './session-settings.ts';
import { commandsOf, NotItsUsage, type CommandAnswer } from './slash-commands.ts';
import { untilStopped } from './until-stopped.ts';

export interface SlashArgs extends Where {
  /** The command, without its slash */
  name: string;
  /** What followed it, as the Markdown the chat writes */
  text: string;
  references?: MessageReferences;
}

/** Keeps a command in its thread, or starts one with it, and has it carried out. What comes of it is said in the thread */
export function slash({ name, text, references, ...where }: SlashArgs, scope: CommandScope<'gone' | 'no-agent' | 'invalid'>): Sent {
  const typed = text ? `/${name} ${text}` : `/${name}`;
  return transact(() => {
    const place = placeFor(where, typed, scope);
    const { thread, session, agent, started } = place;
    const mode = modeNow(sessionById(session)!)?.id;
    const { id: messageId } = chatCommands.addMessage({
      threadId: thread,
      text: typed,
      sender: 'user',
      references,
      isCommand: true,
      command: name,
    });
    const what = { command: name, text, threadId: thread, messageId, agent };
    emitFlowEvent('user.command', { ...what, ...(mode && { mode }), ...(references && { references }) });
    afterCommit(() => {
      carryOut(name, text, place, scope.client).catch((error: unknown) => {
        reportError({ error, title: `Couldn't run /${name}`, source: 'agents', entityId: thread });
      });
    });
    return { threadId: thread, messageId, started };
  });
}

async function carryOut(name: string, text: string, { thread, session, agent }: Place, client: string | undefined): Promise<void> {
  const commands = commandsOf(providerOf(agent));
  if (!Object.hasOwn(commands, name)) return;
  const { usage, takesMarkdown, run } = commands[name];
  const say = createAnswer(thread);
  const show = (threadId: IdOf) => {
    if (client) sendToWindow(client, 'threads', { type: 'OPEN_THREAD_CHAT', threadId });
    else broadcast('threads', { type: 'SHOW_THREAD', threadId });
  };
  try {
    const answer = await run(takesMarkdown ? text : asTyped(text), { thread, session, meanwhile: say, show, signal: untilStopped() });
    if (answer) say(answer);
  } catch (error) {
    say(error instanceof NotItsUsage ? `Usage: \`/${name} ${usage}\`` : `⚠️ /${name}: ${errorMessage(error)}`);
  }
}

/** What is said of a command, in one message: at first that it is being done, where it takes a while, and then what came of it */
function createAnswer(thread: IdOf): (answer: CommandAnswer) => void {
  let message: IdOf | undefined;
  return (answer) => {
    const { text, blocks = [] } = typeof answer === 'string' ? { text: answer } : answer;
    transact(() => {
      // Its thread, or the message itself, may have been deleted while it was carried out
      if (!query.ids(message ?? thread).exists()) return;
      if (message === undefined) {
        message = chatCommands.addMessage({ threadId: thread, text, sender: 'assistant', isCommand: true, blocks }).id;
        return;
      }
      chatCommands.updateMessageState({ messageId: message, updates: { text } });
      for (const block of blocks) chat.updateMessageBlock(message, block);
    });
  };
}
