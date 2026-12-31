// What a turn asks the user, kept where the user sees it: each request is a message of the thread, whose block of type
// `request` shows it and takes the answer. The turn's row names the ones that are open.
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { shortened } from '#features/threads/one-line.ts';
import type { AgentProvider } from './provider.ts';
import { changeTurn, turnById } from './repository.ts';
import type { AgentRequest, Grants, OpenRequest, PermissionChoice, PermissionRequest, RequestAnswer, RequestBlockProps } from './types.ts';
import type { Turn } from '../entities.ts';

/** Adds the message a request is asked in, as the turn names it from then on */
export function putRequest(turn: Turn, id: string, request: AgentRequest): OpenRequest {
  const { id: messageId, blocks = [] } = chatCommands.addMessage({
    threadId: turn.thread,
    text: titleOf(request),
    sender: 'assistant',
    blocks: [{ type: 'request', props: { request } satisfies RequestBlockProps }],
    autoHide: true,
    asUser: true,
    turn: turn.id,
  });
  return { id, kind: request.kind, messageId, blockId: blocks[0].id };
}

/** Has the message say what was answered, or that nothing waits for an answer any more */
export function closeRequest({ messageId, blockId }: Pick<OpenRequest, 'messageId' | 'blockId'>, answer?: RequestAnswer): void {
  const request = requestIn(blockId);
  // The user may have deleted the message
  if (!request) return;
  const kept = answer && withoutSecrets(request, answer);
  chatCommands.changeBlockProps({ blockId, props: { closed: true, ...(kept && { answer: kept }) } });
  const updates = { asideText: summaryOf(request, answer), responseTimestamp: Date.now() };
  chatCommands.updateMessageState({ messageId, updates });
}

/** Takes one of a turn's requests off it. Answers whether the turn waits for no other */
export function settleRequest(turn: Turn, open: OpenRequest, answer?: RequestAnswer): boolean {
  closeRequest(open, answer);
  const requests = turn.requests.filter(({ id }) => id !== open.id);
  changeTurn(turn.id, { requests, state: requests.length > 0 ? 'waiting' : 'running' });
  return requests.length === 0;
}

/** Something the user has not answered yet, and the turn that waits for it */
export interface AskedOfUser {
  turn: Turn;
  open: OpenRequest;
  request: AgentRequest;
}

/** What a block asks, if it is still open */
export function findOpenRequest(messageId: IdOf, blockId: IdOf): AskedOfUser | undefined {
  const turnId = query.ids(messageId).ofType('Message').first(['turn'])?.turn;
  const turn = turnId && turnById(turnId);
  const open = turn?.requests.find((each) => each.blockId === blockId);
  const request = open && requestIn(blockId);
  return turn && open && request ? { turn, open, request } : undefined;
}

function requestIn(blockId: IdOf): AgentRequest | undefined {
  const props = query.ids(blockId).ofType('Block').first(['props'])?.props as RequestBlockProps | undefined;
  return props?.request;
}

/** Why an answer is none to what an agent asked; nothing when it is one */
export function refusalOfAnswer(request: AgentRequest, answer: RequestAnswer, { modes }: Pick<AgentProvider, 'modes'>): string | undefined {
  if (answer.kind !== request.kind) return `An answer to a ${answer.kind} request does not answer a ${request.kind} request`;
  if (request.kind === 'permission' && !choiceIn(request, answer)) return "That isn't one of the choices";
  if (answer.kind !== 'plan' || answer.mode === undefined) return undefined;
  return modes.some(({ id, plans }) => id === answer.mode && !plans)
    ? undefined
    : `A plan can't be carried out in the mode "${answer.mode}"`;
}

/** Whether the user said no, which ends the turn: what to do instead is for them to say */
export function saysNo(request: AgentRequest, answer: RequestAnswer): boolean {
  return choiceIn(request, answer)?.allows === false || (answer.kind === 'plan' && answer.decision === 'deny');
}

/** What an answer changes of the session's settings, for the rest of the turn and those that follow */
export const settingsChangedBy = (request: AgentRequest, answer: RequestAnswer): Record<string, unknown> => ({
  ...choiceIn(request, answer)?.settings,
});

/** Whether it has a plan carried out, here or in a thread of its own */
export const approves = (answer: RequestAnswer): boolean =>
  answer.kind === 'plan' && (answer.decision === 'approve' || answer.decision === 'approve-afresh');

/** What an answer allows the agent for the rest of the thread */
export const grantsBy = (request: AgentRequest, answer: RequestAnswer): Grants | undefined => choiceIn(request, answer)?.grants;

/** Whether what is allowed for good with one permission is what the other needs: two pages of one site do, say */
export function needSameGrants(one: PermissionRequest, other: PermissionRequest): boolean {
  const [grants, others] = [one, other].map(({ choices }) => choices.find((choice) => choice.grants)?.grants);
  return grants !== undefined && one.tool === other.tool && one.bySettings === other.bySettings && isDeepStrictEqual(grants, others);
}

function choiceIn(request: AgentRequest, answer: RequestAnswer): PermissionChoice | undefined {
  return request.kind === 'permission' && answer.kind === 'permission' ? request.choices.find(({ id }) => id === answer.choice) : undefined;
}

function titleOf(request: AgentRequest): string {
  switch (request.kind) {
    case 'plan':
      return 'The plan is ready. Carry it out?';
    case 'question':
      return request.questions.length > 1 ? `The agent has ${request.questions.length} questions` : request.questions[0].question;
    case 'folder':
      return 'Which folder should the agent work in?';
    case 'repository':
      return `Trust this ${request.isInRepository ? 'repository' : 'folder'}?`;
    default:
      return request.title;
  }
}

/** What is left of a request once it is closed, in a line */
function summaryOf(request: AgentRequest, answer: RequestAnswer | undefined): string {
  const about = shortened(aboutOf(request), 60);
  if (!answer) return `Canceled — ${about}`;
  if (answer.kind === 'folder') return `Selected: ${answer.path}`;
  if (answer.kind === 'repository') return `${answer.trusted ? '✓ Trusted' : '✗ Not trusted'} — ${about}`;
  if (answer.kind === 'plan' && answer.decision === 'revise') return `Changes requested — ${about}`;
  if (answer.kind === 'plan' || answer.kind === 'permission') return `${saysNo(request, answer) ? '✗ Denied' : '✓ Approved'} — ${about}`;
  return `Answered — ${about}`;
}

function aboutOf(request: AgentRequest): string {
  switch (request.kind) {
    case 'permission':
      return request.about;
    case 'plan':
      return 'Plan';
    case 'question':
      return request.questions.map(({ header, question }) => header || question).join(', ');
    case 'input':
      return request.title;
    case 'folder':
      return 'Folder';
    case 'repository':
      return basename(request.folder);
  }
}

/** An answer as it may be kept: a value typed into a secret field goes to the agent, and nowhere else */
function withoutSecrets(request: AgentRequest, answer: RequestAnswer): RequestAnswer {
  if (request.kind !== 'input' || answer.kind !== 'input') return answer;
  const secret = new Set(request.fields.filter((field) => field.secret).map(({ id }) => id));
  return { kind: 'input', values: Object.fromEntries(Object.entries(answer.values).filter(([id]) => !secret.has(id))) };
}
