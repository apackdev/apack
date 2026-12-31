// What a chat does with an agent: tell it something, answer it, stop it and set it. The turn that comes of it is the
// runner's (`turn.ts`).
import { afterCommit } from '@apackdev/sdk/ears';
import type { CommandScope } from '@apackdev/sdk/framework';
import { query, transact, update } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { rememberTrust } from '#features/sourceControl/be/trust.ts';
import { chatCommands, threadCommands } from '#features/threads/be/repository/index.ts';
import { inOneLine, shortened } from '#features/threads/one-line.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import { agentOfNewThreads, settingsOfNewThreads } from './defaults.ts';
import { refusalOfModel, settingsOfModel } from './models.ts';
import { changePlan, headingOf } from './plans.ts';
import type { AgentMode } from './provider.ts';
import { agentProviders, providerOf } from './providers/index.ts';
import {
  addSession,
  addTurn,
  changeSession,
  changeTurn,
  findSession,
  latestTurnOf,
  queuedTurnsOf,
  sessionById,
  sessionsOf,
  turnById,
  turnsIn,
} from './repository.ts';
import {
  approves,
  findOpenRequest,
  grantsBy,
  needSameGrants,
  refusalOfAnswer,
  saysNo,
  settingsChangedBy,
  settleRequest,
  type AskedOfUser,
} from './requests.ts';
import { modeCalled, modeOfItsOwn, withGrants, withSettings, type SessionMakings } from './session-settings.ts';
import { refusalOfChange } from './settings-schema.ts';
import { cancelQueued, goOnWith, isHeld, retune, settleTurn, startTurn, stopTurn } from './turn.ts';
import type { AgentRequest, PermissionRequest, PlanRequest, RequestAnswer } from './types.ts';
import type { AgentSession } from '../entities.ts';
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

/** Says something to a thread's agent, or starts a thread with it. What no window asks for, a flow does, and nobody typed it */
export function send(
  { text, references, ...where }: SendArgs,
  scope: Refusing<'gone' | 'no-agent' | 'invalid'> & Pick<CommandScope, 'client'>,
): Sent {
  return transact(() => {
    const { thread, session, started } = placeFor(where, text, scope);
    return { threadId: thread, messageId: say(thread, session, { text, references, composed: !scope.client }), started };
  });
}

type Said = Pick<SendArgs, 'text' | 'references'> & { composed: boolean };

/** Adds a message and the turn that answers it. A turn under way is finished first; one that waits for the user gives way */
function say(thread: IdOf, session: IdOf, { text, references, composed }: Said): IdOf {
  // One message waits at most: a later one takes its place
  cancelQueued(queuedTurnsOf(thread).filter(({ message }) => message));
  const waits = isHeld(thread);
  const turn = addTurn({ thread, session, state: 'queued', requests: [], ...(composed && { composed }) });
  const { id: messageId } = chatCommands.addMessage({
    threadId: thread,
    text,
    sender: 'user',
    references,
    turn,
    ...(waits && { status: 'queued' }),
  });
  changeTurn(turn, { message: messageId });

  if (latestTurnOf(thread)?.state === 'waiting') stopTurn(thread);
  if (!waits) startTurn(turn);
  return messageId;
}

/** A thread's session with an agent, made as it is first needed */
export const sessionFor = (thread: IdOf, provider: string): IdOf =>
  findSession(thread, provider)?.id ?? addSession({ thread, ...makingsFor(thread, provider) });

/**
 * What a thread's session with another agent has: it is to work in the folder that the thread's last agent did, and in the mode
 * where it has one of the name. Which agent does everything unasked, the user says of each
 */
function makingsFor(thread: IdOf, provider: string): SessionMakings {
  const last = latestTurnOf(thread);
  const sessions = sessionsOf(thread);
  const before = last ? sessionById(last.session) : (sessions.find((each) => each.cwd ?? each.asksFolder) ?? sessions[0]);
  const { cwd, asksFolder, distrusts, addDirs } = before ?? {};
  const agent = providerOf(provider);
  const mode = before && modeCalled(agent, modeOfItsOwn(before)?.id);
  const settings = { ...settingsOfNewThreads(agent), ...(!mode?.unasked && mode?.settings) };
  return { provider, cwd, asksFolder, distrusts, addDirs, settings };
}

/** Stops what a thread's agent does, and takes back what waits for it */
export function stop({ threadId }: { threadId: IdOf }): void {
  transact(() => {
    cancelQueued(queuedTurnsOf(threadId));
    stopTurn(threadId);
  });
}

/** Takes back a message that waits. One whose turn has begun stays: its agent was told of it */
export function unqueue({ messageId }: { messageId: IdOf }, { refuse }: Refusing<'under-way'>): void {
  const id = query.ids(messageId).ofType('Message').first(['turn'])?.turn;
  const turn = id && turnById(id);
  if (!turn) return;
  if (turn.state !== 'queued') throw refuse('under-way', 'The agent has already started on this message. Stop it instead.');
  cancelQueued([turn]);
}

export interface AnswerArgs {
  messageId: IdOf;
  blockId: IdOf;
  response: RequestAnswer;
}

export interface Answered {
  /** A thread the answer started, for whoever answered to go on in */
  threadId?: IdOf;
}

/** Answers something an agent asked */
export function answer({ messageId, blockId, response }: AnswerArgs, { refuse }: Refusing<'gone' | 'invalid'>): Answered {
  const asked = findOpenRequest(messageId, blockId);
  if (!asked) throw refuse('gone', 'The agent is no longer waiting for this answer');
  const problem = refusalOfAnswer(asked.request, response, providerOf(sessionById(asked.turn.session)!.provider));
  if (problem) throw refuse('invalid', problem);
  return transact(() => act(asked, response));
}

/** Does what an answer says. One that says no ends the turn: what to do instead is for the user to say */
function act(asked: AskedOfUser, response: RequestAnswer): Answered {
  const { turn, open, request } = asked;
  if (response.kind === 'folder') {
    workIn(asked, response);
    return {};
  }
  if (request.kind === 'repository' && response.kind === 'repository') {
    if (response.trusted) trust(request.repository);
    else workWithout(asked, request.repository);
    return {};
  }

  const session = sessionById(turn.session)!;
  const grants = grantsBy(request, response);
  const isApproved = approves(response);
  const mode = request.kind === 'plan' && response.kind === 'plan' && isApproved && modeToCarryOut(session, request, response.mode);
  changeSession(session.id, {
    ...withSettings(session, { ...settingsChangedBy(request, response), ...(mode && mode.settings) }),
    ...(grants && withGrants(session, grants)),
  });
  if (request.kind === 'plan') changePlan(request.artifactId, { status: isApproved ? 'approved' : 'rejected' });

  const afresh = response.kind === 'plan' && response.decision === 'approve-afresh';
  if (afresh || saysNo(request, response)) {
    settleRequest(turn, open, response);
    cancelQueued(queuedTurnsOf(turn.thread));
    stopTurn(turn.thread);
    return afresh ? { threadId: carryOutAfresh(turn.session, request as PlanRequest) } : {};
  }
  if (!goOnWith(turn.thread, open, response)) takeUpAgain(asked, response);
  else if (grants && request.kind === 'permission') allowOpen(turn.id, (other) => needSameGrants(other, request));
  return {};
}

/** The mode a plan is carried out in: the one chosen as it was approved, or else the one the session has gone into meanwhile */
function modeToCarryOut(session: AgentSession, { mode }: PlanRequest, chosen: string | undefined): AgentMode {
  const now = modeOfItsOwn(session);
  return modeCalled(providerOf(session.provider), chosen ?? (now && !now.plans ? now.id : mode))!;
}

/** Allows what a turn still asks, where something else the user did settles it */
function allowOpen(turn: IdOf, isSettled: (request: PermissionRequest) => boolean): void {
  for (const { messageId, blockId } of turnById(turn)!.requests) {
    const asked = findOpenRequest(messageId, blockId);
    if (asked?.request.kind !== 'permission' || !isSettled(asked.request)) continue;
    act(asked, { kind: 'permission', choice: asked.request.choices.find(({ allows }) => allows)!.id });
  }
}

/** Has a turn that had no folder start in the one the user chose */
function workIn({ turn, open }: AskedOfUser, answer: Extract<RequestAnswer, { kind: 'folder' }>): void {
  const { path, worktree } = answer;
  const session = sessionById(turn.session)!;
  const settings = worktree === undefined ? session.settings : { ...session.settings, worktree };
  changeSession(session.id, { cwd: path, settings });
  workFrom(path);
  settleRequest(turn, open, answer);
  startTurn(turn.id);
}

/** Has a repository be trusted, for Git as for every agent, and each turn that waits for that start */
function trust(repository: string): void {
  rememberTrust(repository);
  afterCommit(() => tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' }));
  for (const turn of turnsIn('waiting')) {
    for (const { messageId, blockId } of turn.requests) {
      const asked = findOpenRequest(messageId, blockId);
      if (asked?.request.kind === 'repository' && asked.request.repository === repository) startAsked(asked, true);
    }
  }
}

/** Has the agent of a turn work without what its repository names, for the rest of the thread */
function workWithout(asked: AskedOfUser, repository: string): void {
  changeSession(asked.turn.session, { distrusts: repository });
  startAsked(asked, false);
}

/** Starts a turn that was asked about its repository first */
function startAsked({ turn, open }: AskedOfUser, trusted: boolean): void {
  settleRequest(turn, open, { kind: 'repository', trusted });
  startTurn(turn.id);
}

/** Has the app work in a folder the user chose from now on: it opens in Code, and new threads work in the one open there */
export function workFrom(folder: string): void {
  afterCommit(() => tell('code', { type: 'SET_BASE_DIRECTORY', path: folder }));
}

/** Has a thread of its own carry a plan out, whose agent starts from the plan alone, set as the one is that made it */
function carryOutAfresh(session: IdOf, { plan }: PlanRequest): IdOf {
  const { provider, cwd, worktreeOf, distrusts, addDirs, allowedTools, settings } = sessionById(session)!;
  const { id: thread } = threadCommands.create({ topic: headingOf(plan) ?? 'Implementation plan', instructions: '' });
  threadCommands.markAsVisited(thread);
  update(thread, { agent: provider });
  const own = addSession({ thread, provider, cwd, worktreeOf, distrusts, addDirs, allowedTools, settings });
  say(thread, own, { text: `Implement the following plan:\n\n${plan}`, composed: true });
  return thread;
}

/** Goes on, in a turn of its own, where the app was restarted before the user answered */
function takeUpAgain({ turn, open, request }: AskedOfUser, response: RequestAnswer): void {
  settleRequest(turn, open, response);
  settleTurn(turnById(turn.id)!, { outcome: 'stopped' });
  const next = addTurn({ thread: turn.thread, session: turn.session, state: 'queued', requests: [], text: inWords(request, response) });
  const allowed = request.kind === 'permission' && response.kind === 'permission' && { ...request, choice: response.choice };
  startTurn(next, allowed ? { allowed } : {});
}

/** An answer as an agent is told it that no longer waits for it */
function inWords(request: AgentRequest, response: RequestAnswer): string {
  if (request.kind === 'permission') {
    return `You were interrupted while you waited for the user to allow this: ${request.title} (${request.about}). They allow it. Go on.`;
  }
  if (request.kind === 'plan' && response.kind === 'plan') {
    return response.decision === 'revise'
      ? `The user wants the plan you made changed:\n\n${response.words || 'They did not say how'}`
      : `The user approved the plan you made. Carry it out now:\n\n${request.plan}`;
  }
  if (request.kind !== 'question' || response.kind !== 'question') return 'Go on.';
  const answers = request.questions.map(({ id, question, options }) => {
    const { selected = [], words } = response.answers[id] ?? {};
    const chosen = selected.map((option) => options.find((each) => each.id === option)?.label ?? option);
    return `- ${question}\n  ${[...chosen, ...(words ? [words] : [])].join(', ') || '(no answer)'}`;
  });
  return `The user answered what you asked:\n\n${answers.join('\n')}`;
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
function take(choice: Choice, session: SessionMakings, { refuse }: Refusing<'invalid'>): Record<string, unknown> {
  const { mode } = choice;
  const provider = providerOf(session.provider);
  const hasMode = mode === undefined || modeCalled(provider, mode);
  const problem = hasMode ? refusalOfModel(choice, session) : `${provider.name} has no mode "${mode}"`;
  if (problem !== undefined) throw refuse('invalid', problem);
  return settingsChosen(choice, session);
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
  retune(id);

  // Put in the mode that asks for nothing, it would not ask any more what it did by its settings alone. All else is still the user's
  const mode = modeOfItsOwn(sessionById(id)!);
  const turn = latestTurnOf(before.thread);
  if (mode?.unasked && mode !== modeOfItsOwn(before) && turn?.session === id) allowOpen(turn.id, ({ bySettings }) => bySettings === true);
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
