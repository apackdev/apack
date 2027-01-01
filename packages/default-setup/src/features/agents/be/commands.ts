// What is asked of the agents: by a window, and by the app's own code (`ask('agents', 'send', { … })`).
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { broadcast, emitFlowEvent } from '#generated/events.ts';
import { AgentNotFound } from './agent-process.ts';
import {
  agentAt,
  changeSettings,
  choose,
  forgetDistrust,
  revoke,
  send,
  sessionAt,
  type ChangeSettingsArgs,
  type ChooseArgs,
  type RevokeArgs,
  type SendArgs,
  type Sent,
  type Where,
} from './agents.ts';
import { answer, type AnswerArgs, type Answered } from './answers.ts';
import { fork, type ForkArgs } from './fork.ts';
import { stop, unqueue } from './messages.ts';
import { findModels } from './models.ts';
import { askOnce } from './one-off.ts';
import type { FoundSkills } from './provider.ts';
import { agentProviders } from './providers/index.ts';
import { findSession, turnById } from './repository.ts';
import { modeNow } from './session-settings.ts';
import { checkAgent, findFolders, setUp, type CheckedAgent, type FoundFolder, type SetUp, type SetUpArgs } from './setup.ts';
import { slash, type SlashArgs } from './slash.ts';
import { skillsOf } from './slash-commands.ts';
import { takeBack, type TakeBackArgs } from './take-back.ts';
import { revert, summarize, type TurnBackArgs } from './turn-back.ts';

export const agentCommands = {
  /** Says something to a thread's agent, or starts a thread with it */
  send(args: SendArgs, scope: CommandScope<'gone' | 'no-agent' | 'invalid'>): Sent {
    const sent = send(args, scope);
    if (sent.started) showUnlessAsked(sent.threadId, scope);
    // What a flow says is not told, or one that answers would answer itself
    if (scope.client) tellFlowsOfMessage(sent, args);
    return sent;
  },

  /** Carries out a slash command in a thread, or starts one with it. What comes of it is said there */
  slash(args: SlashArgs, scope: CommandScope<'gone' | 'no-agent' | 'invalid'>): Sent {
    const sent = slash(args, scope);
    if (sent.started) showUnlessAsked(sent.threadId, scope);
    return sent;
  },

  /** Stops what a thread's agent does, and takes back what waits for it */
  stop: (args: { threadId: IdOf }): void => stop(args),

  /** Takes back a message that waits */
  unqueue: (args: { messageId: IdOf }, scope: CommandScope<'under-way'>): void => unqueue(args, scope),

  /** Answers something an agent asked */
  answer(args: AnswerArgs, scope: CommandScope<'gone' | 'invalid'>): Answered {
    const answered = answer(args, scope);
    if (answered.threadId) showUnlessAsked(answered.threadId, scope);
    return answered;
  },

  /** Keeps which agent a thread talks to, and how that one is to work from there on */
  choose: (args: ChooseArgs, scope: CommandScope<'gone' | 'no-agent' | 'invalid'>): void => choose(args, scope),

  /** Changes what an agent is set to in a thread */
  changeSettings: (args: ChangeSettingsArgs, scope: CommandScope<'invalid'>): void => changeSettings(args, scope),

  /** Takes back something an agent was allowed for the rest of a thread, from its next turn on */
  revoke: (args: RevokeArgs): void => revoke(args),

  /** Has an agent that works without what its repository names ask about that again */
  forgetDistrust: (args: Pick<RevokeArgs, 'threadId' | 'agent'>): void => forgetDistrust(args),

  /** Takes a thread back to before a message, and with `restoreFiles` the files that were changed since */
  revert: (args: TurnBackArgs & { restoreFiles?: boolean }, scope: CommandScope<'gone'>): void => revert(args, scope),

  /** Puts the files a turn changed back as they were before it, or says in its diff which it asks about first */
  takeBack: (args: TakeBackArgs, scope: CommandScope<'gone'>): Promise<void> => takeBack(args, scope),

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

  /** Whether an agent can be talked to: what it is started by, and who is signed in to it */
  async check({ agent: id }: { agent: string }, { refuse, signal }: CommandScope<'no-agent' | 'not-there'>): Promise<CheckedAgent> {
    const agent = agentProviders().find((each) => each.id === id);
    if (!agent) throw refuse('no-agent', `There's no agent "${id}"`);
    try {
      return await checkAgent(agent, signal);
    } catch (error) {
      throw refuse('not-there', whyNotThere(error));
    }
  },

  /** The skills and commands of its own that an agent has where something would be said to it, for a message to begin with */
  async findSkills(where: Where, { refuse, signal }: CommandScope<'gone' | 'no-agent' | 'not-there'>): Promise<FoundSkills> {
    agentAt(where, { refuse });
    try {
      return await skillsOf(sessionAt(where), signal);
    } catch (error) {
      throw refuse('not-there', whyNotThere(error));
    }
  },

  /** Has an agent say which models it has where something would be said to it. From there on the view `models` tells of them */
  async findModels(where: Where, { refuse, signal }: CommandScope<'gone' | 'no-agent' | 'not-there'>): Promise<void> {
    agentAt(where, { refuse });
    try {
      await findModels(sessionAt(where), signal);
    } catch (error) {
      throw refuse('not-there', whyNotThere(error));
    }
  },

  /** The folders the user worked in with the agents lately, the last one first */
  findFolders: (): Promise<FoundFolder[]> => findFolders(),

  /** Sets the app up the first time it is opened, as the user chose */
  setUp: (args: SetUpArgs, { signal }: CommandScope): Promise<SetUp> => setUp(args, signal),
};

/** Why an agent has no answer. The window says itself what can be done where its program isn't found */
const whyNotThere = (error: unknown): string => (error instanceof AgentNotFound ? error.where : errorMessage(error));

/** A window opens the thread it had started from the answer. One that no window asked for is shown in all of them */
function showUnlessAsked(threadId: IdOf, { client }: Pick<CommandScope, 'client'>): void {
  if (!client) afterCommit(() => broadcast('threads', { type: 'SHOW_THREAD', threadId }));
}

/** Tells the flows what the user said */
function tellFlowsOfMessage({ threadId, messageId }: Sent, { text, references }: SendArgs): void {
  const agent = query.ids(threadId).ofType('Thread').first(['agent'])!.agent!;
  const turn = query.ids(messageId).ofType('Message').first(['turn'])!.turn!;
  // One that waits is in the mode it was sent with as it begins
  const mode = turnById(turn)!.mode ?? modeNow(findSession(threadId, agent)!)?.id;
  emitFlowEvent('user.message', { threadId, messageId, text, agent, ...(mode && { mode }), ...(references && { references }) });
}
