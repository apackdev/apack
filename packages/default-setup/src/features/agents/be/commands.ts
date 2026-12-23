// What is asked of the agents: by a window, and by the app's own code (`ask('agents', { type: 'send', … })`).
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { broadcast } from '#generated/events.ts';
import {
  answer,
  changeSettings,
  send,
  stop,
  unqueue,
  type AnswerArgs,
  type Answered,
  type ChangeSettingsArgs,
  type SendArgs,
  type Sent,
} from './agents.ts';
import { tellFlows } from './flow-events.ts';
import { fork, type ForkArgs } from './fork.ts';
import { askOnce } from './one-off.ts';
import { slash, type SlashArgs } from './slash.ts';
import { revert, summarize, type TurnBackArgs } from './turn-back.ts';

export interface ChooseArgs {
  threadId: IdOf;
  /** The agent the next message goes to, by its id */
  agent?: string;
  /** Whether it plans first */
  plan?: boolean;
}

export const agentCommands = {
  /** Says something to a thread's agent, or starts a thread with it */
  send(args: SendArgs, scope: CommandScope<'gone' | 'no-agent'>): Sent {
    const sent = send(args, scope);
    if (sent.started) showUnlessAsked(sent.threadId, scope);
    // What a flow says is not told, or one that answers would answer itself
    if (scope.client) tellFlowsOfMessage(sent, args);
    return sent;
  },

  /** Carries out a slash command in a thread, or starts one with it. What comes of it is said there */
  slash(args: SlashArgs, scope: CommandScope<'gone' | 'no-agent'>): Sent {
    const sent = slash(args, scope);
    if (sent.started) showUnlessAsked(sent.threadId, scope);
    return sent;
  },

  /** Stops what a thread's agent does, and takes back what waits for it */
  stop: (args: { threadId: IdOf }): void => stop(args),

  /** Takes back a message that waits */
  unqueue: (args: { messageId: IdOf }): void => unqueue(args),

  /** Answers something an agent asked */
  answer(args: AnswerArgs, scope: CommandScope<'gone' | 'invalid'>): Answered {
    const answered = answer(args, scope);
    if (answered.threadId) showUnlessAsked(answered.threadId, scope);
    return answered;
  },

  /** Keeps what the composer of a thread is set to, for what is said in it next */
  choose({ threadId, agent, plan }: ChooseArgs, { refuse }: CommandScope<'gone'>): void {
    if (!query.ids(threadId).exists()) throw refuse('gone', 'That thread was deleted');
    write(threadId).setMany({ agent, plan });
  },

  /** Changes what an agent is set to in a thread */
  changeSettings: (args: ChangeSettingsArgs, scope: CommandScope<'invalid'>): void => changeSettings(args, scope),

  /** Takes a thread back to before a message, and with `restoreFiles` the files that were changed since */
  revert: (args: TurnBackArgs & { restoreFiles?: boolean }, scope: CommandScope<'gone'>): void => revert(args, scope),

  /** Has what was said from a message on summed up, and hides it under the summary. What was said before stays as it is */
  summarize: (args: TurnBackArgs, scope: CommandScope<'gone' | 'nothing'>): void => summarize(args, scope),

  /** Starts a thread that goes on from a message of another */
  fork(args: ForkArgs, scope: CommandScope<'gone'>): { threadId: IdOf } {
    const forked = fork(args, scope);
    showUnlessAsked(forked.threadId, scope);
    return forked;
  },

  /** A short answer outside any thread, from the agent chosen for those. What asks need not know which there are: it asks the role `agents` */
  async ask({ system, text }: { system: string; text: string }, { refuse, signal }: CommandScope<'no-answer'>): Promise<string> {
    try {
      return await askOnce({ system, text, signal });
    } catch (error) {
      throw refuse('no-answer', errorMessage(error));
    }
  },
};

/** A window opens the thread it had started from the answer. One that no window asked for is shown in all of them */
function showUnlessAsked(threadId: IdOf, { client }: Pick<CommandScope, 'client'>): void {
  if (!client) afterCommit(() => broadcast('threads', { type: 'SHOW_THREAD', threadId }));
}

/** Tells the flows what the user said */
function tellFlowsOfMessage({ threadId, messageId }: Sent, { text, references }: SendArgs): void {
  const { agent, plan } = query.ids(threadId).ofType('Thread').pickOne(['agent', 'plan'])!;
  tellFlows('user.message', { threadId, messageId, text, agent: agent!, plan: plan!, ...(references && { references }) });
}
