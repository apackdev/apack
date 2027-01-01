// Where something is said, to which agent, and how that one is set there.
import type { IdOf } from '@apackdev/sdk/define';
import type { CommandScope } from '@apackdev/sdk/framework';
import { query, transact, update } from '#generated/ears.ts';
import { threadCommands } from '#features/threads/be/repository/index.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import { inOneLine, shortened } from '#features/threads/one-line.ts';
import { allowOpen } from './answers.ts';
import { agentOfNewThreads, plansNext } from './defaults.ts';
import { say } from './messages.ts';
import { agentProviders, providerOf } from './providers/index.ts';
import { addSession, changeSession, findSession, latestTurnOf, sessionById, sessionsOf } from './repository.ts';
import { asksLeast, type SessionMakings } from './session-settings.ts';
import { refusalOfChange } from './settings-schema.ts';
import { retune } from './turn.ts';

/** Where something is said, and to whom */
export interface Where {
  /** The thread it is said in; absent to start one with it */
  threadId?: IdOf;
  /** The agent it is said to, by its id; absent for the one the thread talks to */
  agent?: string;
  /** Whether the agent is to plan, changing nothing until the plan is approved; absent for what the thread is set to */
  plan?: boolean;
  /** The folder a thread that is started works in; absent for the one the app works in */
  folder?: string;
  /** Has the user asked which folder that is, once its agent needs one */
  pickFolder?: boolean;
}

export interface SendArgs extends Where {
  text: string;
  references?: MessageReferences;
}

export interface Sent {
  threadId: IdOf;
  messageId: IdOf;
  /** Whether the thread was started with it */
  started: boolean;
}

/** What something is given that may refuse what it is asked, of the scope of the command it does it for */
export type Refusing<Kinds extends string> = Pick<CommandScope<Kinds>, 'refuse'>;

/** What a thread is called that begins with `text`, which is Markdown */
export const topicFrom = (text: string): string => shortened(inOneLine(text), 40) || 'New thread';

/** A thread, and its session with the agent it talks to from now on */
export interface Place {
  thread: IdOf;
  session: IdOf;
  /** The agent, by its id */
  agent: string;
  plan: boolean;
  /** Whether the thread was started for this */
  started: boolean;
}

/** The thread that something is said in, where there is one by now, and the agent that it goes to, by its id */
function addressOf({ threadId, agent }: Pick<Where, 'threadId' | 'agent'>, { refuse }: Refusing<'gone' | 'no-agent'>) {
  const found = threadId ? query.ids(threadId).ofType('Thread').first(['agent', 'plan']) : undefined;
  if (threadId && !found) throw refuse('gone', 'This thread was deleted');
  const provider = agent ?? found?.agent ?? agentOfNewThreads().id;
  if (!agentProviders().some(({ id }) => id === provider)) throw refuse('no-agent', `There's no agent "${provider}". Choose another one.`);
  return { found, provider };
}

/** Finds where something is said, in the unit of whoever calls it. A thread that is started for it is named after it */
export function placeFor({ threadId, agent, plan, folder, pickFolder }: Where, said: string, scope: Refusing<'gone' | 'no-agent'>): Place {
  const { found, provider } = addressOf({ threadId, agent }, scope);
  const plans = plan ?? plansNext(found);

  const thread = threadId ?? threadCommands.create({ topic: topicFrom(said), instructions: '' }).id;
  if (!threadId) threadCommands.markAsVisited(thread);
  update(thread, { agent: provider, plan: plans });
  const session = threadId ? sessionFor(thread, provider) : addSession({ thread, ...makingsIn({ folder, pickFolder }, provider) });
  return { thread, session, agent: provider, plan: plans, started: !threadId };
}

/** The session that something said here would go to, or what the one is to have that would be made for it */
export function sessionAt({ threadId, agent, ...where }: Omit<Where, 'plan'>, scope: Refusing<'gone' | 'no-agent'>): SessionMakings {
  const { provider } = addressOf({ threadId, agent }, scope);
  return threadId ? (findSession(threadId, provider) ?? makingsFor(threadId, provider)) : makingsIn(where, provider);
}

/** What the first session of a thread has that is started here */
const makingsIn = ({ folder, pickFolder }: Pick<Where, 'folder' | 'pickFolder'>, provider: string): SessionMakings => ({
  provider,
  cwd: folder,
  ...(pickFolder && { asksFolder: true }),
  settings: {},
});

/** Says something to a thread's agent, or starts a thread with it. What no window asks for, a flow does, and nobody typed it */
export function send({ text, references, ...where }: SendArgs, scope: Refusing<'gone' | 'no-agent'> & Pick<CommandScope, 'client'>): Sent {
  return transact(() => {
    const { thread, session, plan, started } = placeFor(where, text, scope);
    return { threadId: thread, messageId: say(thread, session, { text, references, plan, composed: !scope.client }), started };
  });
}

/** A thread's session with an agent, made as it is first needed */
export const sessionFor = (thread: IdOf, provider: string): IdOf =>
  findSession(thread, provider)?.id ?? addSession({ thread, ...makingsFor(thread, provider) });

/** What a thread's session with another agent has: it is to work in the folder that the thread's last agent did */
function makingsFor(thread: IdOf, provider: string): SessionMakings {
  const last = latestTurnOf(thread);
  const before = last ? sessionById(last.session) : sessionsOf(thread).find((each) => each.cwd ?? each.asksFolder);
  const { cwd, asksFolder, distrusts, addDirs } = before ?? {};
  return { provider, cwd, asksFolder, distrusts, addDirs, settings: {} };
}

export interface ChangeSettingsArgs {
  threadId: IdOf;
  /** The agent, by its id */
  agent: string;
  /** The settings to change, by name. One that is `null` goes back to the agent's default */
  change: Record<string, unknown>;
}

/** Changes what an agent is set to in a thread. By what it says of what the agent asks about, a turn under way goes at once */
export function changeSettings({ threadId, agent, change }: ChangeSettingsArgs, { refuse }: Refusing<'invalid'>): void {
  const problem = refusalOfChange(providerOf(agent).settings, change);
  if (problem) throw refuse('invalid', problem);
  transact(() => {
    const before = sessionById(sessionFor(threadId, agent))!;
    const { id, settings } = before;
    const changed = Object.entries({ ...settings, ...change }).filter(([, value]) => value !== null);
    changeSession(id, { settings: Object.fromEntries(changed) });
    const heard = retune(id);

    // What a goal adds to them is for its own turns, and settles nothing that was asked before
    const isLeast = (session = sessionById(id)) => session !== undefined && asksLeast({ ...session, goal: undefined });
    const turn = latestTurnOf(threadId);
    if (turn?.session !== id || isLeast(before) || !isLeast()) return;
    // Set to ask for as little as it can, it would not ask any more what it did by its settings alone. All else is still the user's
    const allow = () => allowOpen(turn.id, ({ bySettings }) => bySettings === true);
    allow();
    // Nor what it asked before it read of that, unless it may not go by it
    void heard.then((isHeard) => isHeard && isLeast() && transact(allow));
  });
}

export interface RevokeArgs {
  threadId: IdOf;
  /** The agent, by its id */
  agent: string;
  /** A rule or a folder, as its session has it */
  grant: string;
}

/** Has an agent ask again about what it was allowed for the rest of a thread, from its next turn on */
export function revoke({ threadId, agent, grant }: RevokeArgs): void {
  transact(() => {
    const session = findSession(threadId, agent);
    if (!session) return;
    const { id, allowedTools = [], addDirs = [] } = session;
    const isAnother = (each: string) => each !== grant;
    changeSession(id, { allowedTools: allowedTools.filter(isAnother), addDirs: addDirs.filter(isAnother) });
  });
}

/** Has an agent that works without what its repository names go by whether that is trusted again. Its next turn asks where it isn't */
export function forgetDistrust({ threadId, agent }: Pick<RevokeArgs, 'threadId' | 'agent'>): void {
  transact(() => {
    const session = findSession(threadId, agent);
    if (session) changeSession(session.id, { distrusts: undefined });
  });
}
