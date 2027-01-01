// Where something is said, to which agent, and how that one is set there.
import type { IdOf } from '@apackdev/sdk/define';
import type { CommandScope } from '@apackdev/sdk/framework';
import { query, transact, update } from '#generated/ears.ts';
import { threadCommands } from '#features/threads/be/repository/index.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import { inOneLine, shortened } from '#features/threads/one-line.ts';
import { allowOpen } from './answers.ts';
import { agentOfNewThreads, modeOfNewThreads, settingsOfNewThreads } from './defaults.ts';
import { say } from './messages.ts';
import { refusalOfModel, settingsOfModel } from './models.ts';
import { modeCalled } from './modes.ts';
import type { AgentMode } from './provider.ts';
import { agentProviders, providerOf } from './providers/index.ts';
import { addSession, changeSession, findSession, latestTurnOf, sessionById, sessionsOf } from './repository.ts';
import { modeAfterPlanning, modeOfItsOwn, withSettings, type SessionMakings } from './session-settings.ts';
import { refusalOfChange } from './settings-schema.ts';
import { retune } from './turn.ts';
import type { ChosenModel } from '../model-choice.ts';

/** Who answers from here on, and how that one works. What is left out stays as the thread has it, or is as new ones start */
export interface Choice extends ChosenModel {
  /** The agent, by its id */
  agent?: string;
  /** One of its modes, by its id */
  mode?: string;
}

/** Where something is said, and to whom */
export interface Where extends Choice {
  /** The thread it is said in; absent to start one with it */
  threadId?: IdOf;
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
  /** Whether the thread was started for this */
  started: boolean;
}

/** The agent that something said there goes to, by its id: the one it is said to, the one its thread talks to, or that of new threads */
const agentMeant = ({ threadId, agent }: Pick<Where, 'threadId' | 'agent'>): string =>
  agent ?? (threadId && query.ids(threadId).ofType('Thread').first(['agent'])?.agent) ?? agentOfNewThreads().id;

/** The same for something that is to be done there, which needs both the thread and the agent */
export function agentAt(where: Pick<Where, 'threadId' | 'agent'>, { refuse }: Refusing<'gone' | 'no-agent'>): string {
  if (where.threadId && !query.ids(where.threadId).exists()) throw refuse('gone', 'This thread was deleted');
  const agent = agentMeant(where);
  if (!agentProviders().some(({ id }) => id === agent)) throw refuse('no-agent', `There's no agent "${agent}". Choose another one.`);
  return agent;
}

/** Finds where something is said, in the unit of whoever calls it. A thread that is started for it is named after it */
export function placeFor(where: Where, said: string, scope: Refusing<'gone' | 'no-agent' | 'invalid'>): Place {
  const { threadId } = where;
  const agent = agentAt(where, scope);
  const thread = threadId ?? threadCommands.create({ topic: topicFrom(said), instructions: '' }).id;
  if (!threadId) threadCommands.markAsVisited(thread);
  update(thread, { agent });
  const session = threadId ? sessionFor(thread, agent) : addSession({ thread, ...makingsIn(where, agent) });
  setSession(session, take(where, sessionById(session)!, scope));
  return { thread, session, agent, started: !threadId };
}

/** The session that something said there would go to, or what the one has that would be made for it, with what is chosen there */
export function sessionAt(where: Where): SessionMakings {
  const session = sessionOf(where);
  return { ...session, ...withSettings(session, settingsChosen(where, session)) };
}

/** The same with what was chosen before alone */
function sessionOf(where: Where): SessionMakings {
  const { threadId } = where;
  const agent = agentMeant(where);
  return threadId ? (findSession(threadId, agent) ?? makingsFor(threadId, agent)) : makingsIn(where, agent);
}

/** What the first session of a thread has that is started here */
const makingsIn = ({ folder, pickFolder }: Pick<Where, 'folder' | 'pickFolder'>, provider: string): SessionMakings => ({
  provider,
  cwd: folder,
  ...(pickFolder && { asksFolder: true }),
  settings: settingsOfNewThreads(providerOf(provider)),
});

/**
 * Says something to a thread's agent, or starts a thread with it. What no window asks for, a flow does, and nobody typed it. The mode
 * that it is said with is for the turn that answers it, and nothing that one under way is to go by
 */
export function send(
  { text, references, mode, ...where }: SendArgs,
  scope: Refusing<'gone' | 'no-agent' | 'invalid'> & Pick<CommandScope, 'client'>,
): Sent {
  return transact(() => {
    const { thread, session, agent, started } = placeFor(where, text, scope);
    assertMode(mode, agent, scope);
    return { threadId: thread, messageId: say(thread, session, { text, references, mode, composed: !scope.client }), started };
  });
}

/** A thread's session with an agent, made as it is first needed */
export const sessionFor = (thread: IdOf, provider: string): IdOf =>
  findSession(thread, provider)?.id ?? addSession({ thread, ...makingsFor(thread, provider) });

/**
 * What a thread's session with another agent has: it is to work in the folder that the thread's last agent did, and in the mode
 * where it has one of the name, which goes for the mode that a plan is to be carried out in too. Which agent does everything unasked,
 * the user says of each
 */
function makingsFor(thread: IdOf, provider: string): SessionMakings {
  const last = latestTurnOf(thread);
  const sessions = sessionsOf(thread);
  const before = last ? sessionById(last.session) : (sessions.find((each) => each.cwd ?? each.asksFolder) ?? sessions[0]);
  const { cwd, asksFolder, distrusts, addDirs } = before ?? {};
  const agent = providerOf(provider);
  const asIn = (mode: AgentMode | undefined) => {
    const its = modeCalled(agent, mode?.id);
    return its?.unasked ? undefined : its?.settings;
  };
  const mode = before && modeOfItsOwn(before);
  const settings = { ...settingsOfNewThreads(agent), ...asIn(mode) };
  const beforePlanning = before && mode?.plans && asIn(modeAfterPlanning(before));
  return { provider, cwd, asksFolder, distrusts, addDirs, settings, beforePlanning };
}

/**
 * Has the agent of a thread that came in from a file be in the mode that it was in there, where it does no more in that than where new
 * threads start: the file may be of anyone
 */
export function takeInMode(thread: IdOf, agent: string, mode: string): void {
  const provider = agentProviders().find(({ id }) => id === agent);
  const was = provider && modeCalled(provider, mode);
  if (!was) return;
  const { modes } = provider;
  if (was.plans || modes.indexOf(was) < modes.indexOf(modeOfNewThreads(provider))) setSession(sessionFor(thread, agent), was.settings);
}

export interface ChooseArgs extends Choice {
  threadId: IdOf;
}

/** Keeps who a thread talks to, and sets that one to what was chosen for it */
export function choose({ threadId, ...choice }: ChooseArgs, scope: Refusing<'gone' | 'no-agent' | 'invalid'>): void {
  const agent = agentAt({ threadId, ...choice }, scope);
  const change = take(choice, sessionOf({ threadId, agent }), scope);
  transact(() => {
    update(threadId, { agent });
    if (Object.keys(change).length > 0) setSession(sessionFor(threadId, agent), change);
  });
}

/** What a choice comes to in the settings of a session that it is made for */
const settingsChosen = (choice: Choice, session: SessionMakings): Record<string, unknown> => ({
  ...modeCalled(providerOf(session.provider), choice.mode)?.settings,
  ...settingsOfModel(choice, session),
});

/** The same, where the session's agent can be set to it */
function take(choice: Choice, session: SessionMakings, scope: Refusing<'invalid'>): Record<string, unknown> {
  assertMode(choice.mode, session.provider, scope);
  const problem = refusalOfModel(choice, session);
  if (problem !== undefined) throw scope.refuse('invalid', problem);
  return settingsChosen(choice, session);
}

/** Throws where an agent has no such mode */
function assertMode(mode: string | undefined, agent: string, { refuse }: Refusing<'invalid'>): void {
  const provider = providerOf(agent);
  if (mode !== undefined && !modeCalled(provider, mode)) throw refuse('invalid', `${provider.name} has no mode "${mode}"`);
}

export interface ChangeSettingsArgs {
  threadId: IdOf;
  /** The agent, by its id */
  agent: string;
  /** The settings to change, by name. One that is `null` goes back to the agent's default */
  change: Record<string, unknown>;
}

/** Changes what an agent is set to in a thread */
export function changeSettings({ threadId, agent, change }: ChangeSettingsArgs, { refuse }: Refusing<'invalid'>): void {
  const problem = refusalOfChange(providerOf(agent).settings, change);
  if (problem) throw refuse('invalid', problem);
  transact(() => setSession(sessionFor(threadId, agent), change));
}

/** Sets a session, in the unit of whoever calls it. A turn under way goes at once by what it can (`atOnce`) */
function setSession(id: IdOf, change: Record<string, unknown>): void {
  if (Object.keys(change).length === 0) return;
  const before = sessionById(id)!;
  changeSession(id, withSettings(before, change));
  const heard = retune(id);

  // What a goal adds to them is for its own turns, and settles nothing that was asked before
  const isUnasked = (session = sessionById(id)) => session !== undefined && modeOfItsOwn(session)?.unasked === true;
  const turn = latestTurnOf(before.thread);
  if (turn?.session !== id || isUnasked(before) || !isUnasked()) return;
  // Put in the mode that asks for nothing, it would not ask any more what it did by its settings alone. All else is still the user's
  const allow = () => allowOpen(turn.id, ({ bySettings }) => bySettings === true);
  allow();
  // Nor what it asked before it read of that, unless it may not go by it
  void heard.then((isHeard) => isHeard && isUnasked() && transact(allow));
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
