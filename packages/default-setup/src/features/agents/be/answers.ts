// What the user answers an agent that asks something, and what follows from that: for its turn, for the thread, and for what else
// it asks.
import type { IdOf } from '@apackdev/sdk/define';
import { afterCommit } from '@apackdev/sdk/ears';
import { transact, update } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { rememberTrust } from '#features/sourceControl/be/trust.ts';
import { threadCommands } from '#features/threads/be/repository/index.ts';
import type { Refusing } from './agents.ts';
import { workFrom } from './defaults.ts';
import { say } from './messages.ts';
import { modeCalled } from './modes.ts';
import { changePlan, headingOf } from './plans.ts';
import { providerOf } from './providers/index.ts';
import { addSession, addTurn, changeSession, queuedTurnsOf, sessionById, turnById, turnsIn } from './repository.ts';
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
import { afterPlanning, backToPlanning, withGrants, withSettings } from './session-settings.ts';
import { cancelQueued, goOnWith, settleTurn, startTurn, stopTurn } from './turn.ts';
import type { AgentRequest, PermissionRequest, PlanAnswer, PlanRequest, RepositoryRequest, RequestAnswer } from './types.ts';
import type { AgentSession } from '../entities.ts';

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
    if (response.trusted) trust(request);
    else workWithout(asked, request.repository);
    return {};
  }

  const session = sessionById(turn.session)!;
  const grants = grantsBy(request, response);
  changeSession(session.id, {
    ...withSettings(session, response.kind === 'plan' ? settingsAfter(response, session) : settingsChangedBy(request, response)),
    ...(grants && withGrants(session, grants)),
  });
  if (request.kind === 'plan') changePlan(request.artifactId, { status: approves(response) ? 'approved' : 'rejected' });

  const afresh = response.kind === 'plan' && response.decision === 'approve-afresh' ? response : undefined;
  if (afresh || saysNo(request, response)) {
    settleRequest(turn, open, response);
    cancelQueued(queuedTurnsOf(turn.thread));
    stopTurn(turn.thread);
    return afresh ? { threadId: carryOutAfresh(turn.session, request as PlanRequest, afresh.mode) } : {};
  }
  if (!goOnWith(turn.thread, open, response)) takeUpAgain(asked, response);
  else if (grants && request.kind === 'permission') allowOpen(turn.id, (other) => needSameGrants(other, request));
  return {};
}

/**
 * What of a session's settings an answer on its plan changes. A plan is carried out in the mode that is chosen as it is approved, or in
 * the one that the session was put in meanwhile, or else as the session was set before it planned
 */
function settingsAfter({ decision, mode }: PlanAnswer, session: AgentSession): Record<string, unknown> {
  switch (decision) {
    case 'approve':
      return modeCalled(providerOf(session.provider), mode)?.settings ?? afterPlanning(session);
    // What was chosen is for the thread of its own that carries it out
    case 'approve-afresh':
      return afterPlanning(session);
    case 'revise':
      return backToPlanning(session);
    case 'deny':
      return {};
  }
}

/** Allows what a turn still asks, where something else the user did settles it */
export function allowOpen(turn: IdOf, isSettled: (request: PermissionRequest) => boolean): void {
  for (const { messageId, blockId } of turnById(turn)?.requests ?? []) {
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

/** Has a repository be trusted, for Git as for every agent, but where nobody could see what Git runs there */
function trust({ repository, gitUnseen }: RepositoryRequest): void {
  rememberTrust(repository, { gitUnseen });
  afterCommit(() => tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' }));
  startTrusted(repository);
}

/** Starts each turn that waits for a repository to be trusted, once it is */
export function startTrusted(repository: string): void {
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

/** Has a thread of its own carry a plan out, whose agent starts from the plan alone, set as the one is that made it, but for its mode */
function carryOutAfresh(session: IdOf, { plan }: PlanRequest, mode: string | undefined): IdOf {
  const { provider, cwd, worktreeOf, distrusts, addDirs, allowedTools, settings } = sessionById(session)!;
  const { id: thread } = threadCommands.create({ topic: headingOf(plan) ?? 'Implementation plan', instructions: '' });
  threadCommands.markAsVisited(thread);
  update(thread, { agent: provider });
  const own = addSession({
    thread,
    provider,
    cwd,
    worktreeOf,
    distrusts,
    addDirs,
    allowedTools,
    settings: { ...settings, ...modeCalled(providerOf(provider), mode)?.settings },
  });
  say(thread, own, { text: `Implement the following plan:\n\n${plan}`, composed: true });
  return thread;
}

/** Goes on, in a turn of its own, where the app was restarted before the user answered */
function takeUpAgain({ turn, open, request }: AskedOfUser, response: RequestAnswer): void {
  settleRequest(turn, open, response);
  settleTurn(turnById(turn.id)!, { outcome: 'stopped' });
  const next = addTurn({
    thread: turn.thread,
    session: turn.session,
    state: 'queued',
    requests: [],
    text: inWords(request, response),
    ...(request.kind === 'permission'
      && response.kind === 'permission' && { allowed: { tool: request.tool, input: request.input, choice: response.choice } }),
  });
  startTurn(next);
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
