// What a turn asks the user, kept where the user sees it: each request is a message of the thread, whose block of type
// `request` shows it and takes the answer. The turn's row names the ones that are open.
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { changeTurn, turnById } from './repository.ts';
import type { AgentRequest, OpenRequest, PermissionChoice, RequestAnswer, RequestBlockProps } from './types.ts';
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
  const turnId = query.ids(messageId).ofType('Message').pickOne(['turn'])?.turn;
  const turn = turnId && turnById(turnId);
  const open = turn?.requests.find((each) => each.blockId === blockId);
  const request = open && requestIn(blockId);
  return turn && open && request ? { turn, open, request } : undefined;
}

export function requestIn(blockId: IdOf): AgentRequest | undefined {
  const props = query.ids(blockId).ofType('Block').pickOne(['props'])?.props as RequestBlockProps | undefined;
  return props?.request;
}

/** Why an answer is none to what was asked; nothing when it is one */
export function refusalOfAnswer(request: AgentRequest, answer: RequestAnswer): string | undefined {
  if (answer.kind !== request.kind) return `An answer to a ${answer.kind} request does not answer a ${request.kind} request`;
  if (request.kind === 'permission' && !choiceIn(request, answer)) return 'That is none of the choices';
  return undefined;
}

/** Whether the user said no, which ends the turn: what to do instead is for them to say */
export function saysNo(request: AgentRequest, answer: RequestAnswer): boolean {
  return choiceIn(request, answer)?.allows === false || (answer.kind === 'plan' && answer.decision === 'deny');
}

/** What an answer changes of the session's settings, for the rest of the turn and those that follow */
export function settingsChangedBy(request: AgentRequest, answer: RequestAnswer): Record<string, unknown> {
  if (request.kind === 'plan') return answer.kind === 'plan' && answer.decision === 'approve' ? { ...request.settings } : {};
  return { ...choiceIn(request, answer)?.settings };
}

function choiceIn(request: AgentRequest, answer: RequestAnswer): PermissionChoice | undefined {
  return request.kind === 'permission' && answer.kind === 'permission' ? request.choices.find(({ id }) => id === answer.choice) : undefined;
}

function titleOf(request: AgentRequest): string {
  switch (request.kind) {
    case 'plan':
      return 'The plan is ready. Shall it be carried out?';
    case 'question':
      return request.questions.length > 1 ? `It has ${request.questions.length} questions` : request.questions[0].question;
    case 'folder':
      return 'Which folder shall it work in?';
    default:
      return request.title;
  }
}

/** What is left of a request once it is closed, in a line */
function summaryOf(request: AgentRequest, answer: RequestAnswer | undefined): string {
  const about = shortened(aboutOf(request), 60);
  if (!answer) return `Cancelled — ${about}`;
  if (answer.kind === 'folder') return `Selected: ${answer.path}`;
  if (answer.kind === 'plan' && answer.decision === 'revise') return `Changes asked for — ${about}`;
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
  }
}

const shortened = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/** An answer as it may be kept: a value typed into a secret field goes to the agent, and nowhere else */
function withoutSecrets(request: AgentRequest, answer: RequestAnswer): RequestAnswer {
  if (request.kind !== 'input' || answer.kind !== 'input') return answer;
  const secret = new Set(request.fields.filter((field) => field.secret).map(({ id }) => id));
  return { kind: 'input', values: Object.fromEntries(Object.entries(answer.values).filter(([id]) => !secret.has(id))) };
}
