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
import { agentOfNewThreads, plansNext } from './defaults.ts';
import { changePlan, headingOf } from './plans.ts';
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
  findOpenRequest,
  grantsBy,
  needSameGrants,
  refusalOfAnswer,
  saysNo,
  settingsChangedBy,
  settleRequest,
  type AskedOfUser,
} from './requests.ts';
import { asksLeast, withGrants, type SessionMakings } from './session-settings.ts';
import { refusalOfChange } from './settings-schema.ts';
import { cancelQueued, goOnWith, isHeld, retune, settleTurn, startTurn, stopTurn } from './turn.ts';
import type { AgentRequest, PermissionRequest, PlanRequest, RequestAnswer } from './types.ts';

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

type Said = Pick<SendArgs, 'text' | 'references'> & Record<'plan' | 'composed', boolean>;

/** Adds a message and the turn that answers it. A turn under way is finished first; one that waits for the user gives way */
function say(thread: IdOf, session: IdOf, { text, references, plan, composed }: Said): IdOf {
  // One message waits at most: a later one takes its place
  cancelQueued(queuedTurnsOf(thread).filter(({ message }) => message));
  const waits = isHeld(thread);
  const turn = addTurn({ thread, session, state: 'queued', requests: [], ...(plan && { plan }), ...(composed && { composed }) });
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

/** What a thread's session with another agent has: it is to work in the folder that the thread's last agent did */
function makingsFor(thread: IdOf, provider: string): SessionMakings {
  const last = latestTurnOf(thread);
  const before = last ? sessionById(last.session) : sessionsOf(thread).find((each) => each.cwd ?? each.asksFolder);
  const { cwd, asksFolder, distrusts, addDirs } = before ?? {};
  return { provider, cwd, asksFolder, distrusts, addDirs, settings: {} };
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
  const problem = refusalOfAnswer(asked.request, response);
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
  changeSession(session.id, {
    settings: { ...session.settings, ...settingsChangedBy(request, response) },
    ...(grants && withGrants(session, grants)),
  });
  const afresh = response.kind === 'plan' && response.decision === 'approve-afresh';
  if (request.kind === 'plan' && response.kind === 'plan') {
    const approved = afresh || response.decision === 'approve';
    changePlan(request.artifactId, { status: approved ? 'approved' : 'rejected' });
    if (approved) {
      update(turn.thread, { plan: false });
      changeTurn(turn.id, { plan: undefined });
    }
  }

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

/** Has a thread of its own carry a plan out, whose agent starts from the plan alone */
function carryOutAfresh(session: IdOf, { plan, settings }: PlanRequest): IdOf {
  const { provider, cwd, worktreeOf, distrusts, addDirs, allowedTools, settings: changed } = sessionById(session)!;
  const { id: thread } = threadCommands.create({ topic: headingOf(plan) ?? 'Implementation plan', instructions: '' });
  threadCommands.markAsVisited(thread);
  update(thread, { agent: provider, plan: false });
  const own = addSession({ thread, provider, cwd, worktreeOf, distrusts, addDirs, allowedTools, settings: { ...changed, ...settings } });
  say(thread, own, { text: `Implement the following plan:\n\n${plan}`, plan: false, composed: true });
  return thread;
}

/** Goes on, in a turn of its own, where the app was restarted before the user answered */
function takeUpAgain({ turn, open, request }: AskedOfUser, response: RequestAnswer): void {
  settleRequest(turn, open, response);
  const left = turnById(turn.id)!;
  settleTurn(left, { outcome: 'stopped' });
  const next = addTurn({
    thread: turn.thread,
    session: turn.session,
    state: 'queued',
    requests: [],
    text: inWords(request, response),
    ...(left.plan && { plan: true }),
  });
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
    retune(id);

    // Set to ask for as little as it can, it would not ask any more what it did by its settings alone. All else is still the user's
    const asksLess = !asksLeast(before) && asksLeast(sessionById(id)!);
    const turn = latestTurnOf(threadId);
    if (asksLess && turn?.session === id) allowOpen(turn.id, ({ bySettings }) => bySettings === true);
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
