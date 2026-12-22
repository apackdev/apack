/**
 * What a turn asks the user before it goes on: to run a command or change files, or what it wants to know, which the app
 * server waits on, and whether to carry out a plan, which starts another turn. The answer comes back through the flow,
 * for the `pendingRequests` kept on the thread.
 */

import type { BlockResponse } from '#features/threads/be/types.ts';
import type { CodexAnswers, CodexApprovalRequest, CodexQuestion, CodexQuestionsRequest } from '#features/code/be/services/codex/types.ts';
import type { TurnContext } from './turn-types.ts';
import { allowForSession, getCodexState, keepRequest, type PendingRequest } from './thread-context.ts';

const DECISIONS = [
  { label: 'Allow', variant: 'primary', flags: { decision: 'accept' } },
  { label: 'Allow for session', variant: 'neutral', flags: { decision: 'acceptForSession' } },
  { label: 'Deny', variant: 'danger', flags: { decision: 'decline' } },
];

/**
 * Puts a request of the app server's to the user, or allows it on a thread whose requests are reviewed for them.
 * `files` are what the item it is about would change, which the request itself does not name
 */
export function askForApproval(ctx: TurnContext, request: CodexApprovalRequest, files: string[]): void {
  const { services, threadId } = ctx;
  const reason = request.params.reason || '';
  const { text, summary } = describeRequest(request, files);
  const { messageId } = services.chat.sendBlockMessage({
    threadId,
    text: reason ? `${text}\n\n**Reason:** ${reason}` : text,
    blocks: [{ type: 'approval', props: { content: reason, options: DECISIONS } }],
    forkable: false,
    autoHide: true,
    asUser: true,
    asideContext: summary,
  });

  const pending = { kind: 'approval', messageId, requestId: request.id, summary } as const;
  if (getCodexState(services, threadId)?.approvalMode === 'auto_review') allowForSession(services, threadId, pending);
  else waitForUser(ctx, pending);
}

/** Puts Codex's questions to the user: each with its options, their own words where it takes them, or both */
export function askQuestions(ctx: TurnContext, { id: requestId, params: { questions } }: CodexQuestionsRequest): void {
  const { services, threadId } = ctx;
  const summary = questions.map(({ header, question }) => header || question).join(', ');

  // What is typed in the chat is kept in it, so a secret is not asked for there: Codex goes on without the answer
  const secret = questions.some(({ isSecret }) => isSecret);
  if (secret || questions.length === 0) {
    try {
      services.codex.answerQuestions(requestId, {});
    } catch {
      /* the app server is gone, and what it asked with it */
    }
    if (secret) {
      const text = `Codex asked for something to be kept secret (${summary}), which a chat can't do, so it was not given an answer.`;
      services.chat.sendSystemMessage({ threadId, text });
    }
    return;
  }

  const { messageId } = services.chat.sendQuestionBlock({
    threadId,
    text: summary,
    prompt: summary,
    questions: questions.map(({ question, header, options, isOther }) => ({
      question,
      header,
      options: (options ?? []).map(({ label, description }) => ({ id: label, label, description: description || undefined })),
      allowCustom: isOther || !options?.length,
    })),
    forkable: false,
    autoHide: true,
    asUser: true,
    asideContext: summary,
  });
  waitForUser(ctx, { kind: 'questions', messageId, requestId, summary, questions });
}

/** What Codex's own client answers with beside a note, where the user took none of a question's options */
const NONE_OF_THE_OPTIONS = 'None of the above';

/** The answers a question block gave, as Codex's own client gives them: an option by its label, other words as a note */
export function answersTo(questions: CodexQuestion[], response: BlockResponse): CodexAnswers {
  return Object.fromEntries(
    questions.map(({ id, question, options }) => {
      // One question is answered with the answer alone, and several each by its question
      const answer = typeof response === 'string' ? response : (response as Record<string, string | undefined>)[question];
      if (!answer) return [id, { answers: [] }];
      if (options?.some(({ label }) => label === answer)) return [id, { answers: [answer] }];
      return [id, { answers: [...(options?.length ? [NONE_OF_THE_OPTIONS] : []), `user_note: ${answer}`] }];
    }),
  );
}

/** Puts the plan of a planning turn to the user, who may approve it or say what to change */
export function askAboutPlan(ctx: TurnContext, plan: string): void {
  const { services, threadId } = ctx;
  const { messageId } = services.chat.sendBlockMessage({
    threadId,
    text: 'Codex has a plan — review and approve, or provide feedback to refine it.',
    blocks: [
      { type: 'markdown', props: { content: plan, label: 'Plan' } },
      { type: 'prompt', props: { content: 'Approve this plan, or suggest changes.' } },
      { type: 'text', props: { placeholder: 'Suggest changes to the plan...', multiline: true } },
      {
        type: 'approval',
        props: {
          options: [
            { label: 'Approve', variant: 'primary', flags: { decision: 'accept' } },
            { label: 'Deny', variant: 'neutral', flags: { decision: 'decline' } },
          ],
        },
      },
    ],
    forkable: false,
    autoHide: true,
    asUser: true,
  });
  waitForUser(ctx, { kind: 'plan', messageId, summary: 'Plan approval' });
}

/** Keeps what is being asked on the thread, and tells the flow the turn waits */
function waitForUser({ services, threadId }: TurnContext, request: PendingRequest): void {
  keepRequest(services, threadId, request);
  services.emitter.tell(
    { role: 'brain' },
    {
      type: 'TRIGGER_BRAIN_EVENT',
      eventType: 'cdx.stream.paused',
      payload: { threadId, kind: request.kind },
    },
  );
}

/** What a request is for, as the user is asked it and in short */
function describeRequest({ method, params }: CodexApprovalRequest, files: string[]): { text: string; summary: string } {
  if (method === 'item/commandExecution/requestApproval') {
    const host = params.networkApprovalContext?.host;
    if (host) return { text: `Codex wants to connect to: \`${host}\``, summary: host };
    if (params.command) return { text: `Codex wants to run: \`${params.command}\``, summary: params.command };
    return { text: 'Codex wants to run a command', summary: 'Command' };
  }
  const named = files.length > 0 ? `: ${files.map((file) => `\`${file}\``).join(', ')}` : ' files';
  const root = params.grantRoot ? `, and anything else under \`${params.grantRoot}\`` : '';
  return { text: `Codex wants to modify${named}${root}`, summary: files.join(', ') || 'File changes' };
}
