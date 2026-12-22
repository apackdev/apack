/**
 * What a turn asks the user before it goes on: to run a command or change files, which the app server waits on, and
 * whether to carry out a plan, which starts another turn. The answer comes back through the flow, from the
 * `pendingApproval` kept on the thread.
 */

import type { Services, EntityId } from '#generated/services.ts';
import type { TurnContext } from './turn-types.ts';
import { getCodexState, persistCodexState, type CodexThreadState } from './thread-context.ts';

const DECISIONS = [
  { label: 'Allow', variant: 'primary', flags: { decision: 'accept' } },
  { label: 'Allow for session', variant: 'neutral', flags: { decision: 'acceptForSession' } },
  { label: 'Deny', variant: 'danger', flags: { decision: 'decline' } },
];

/** Puts a request of the app server's to the user, or allows it on a thread whose requests are reviewed for them */
export function askForApproval({ services, threadId }: TurnContext, method: string, requestId: number, params: any): void {
  const reason = params.reason || '';
  const { text, summary } = describeRequest(method, params);
  const { messageId } = services.chat.sendBlockMessage({
    threadId,
    text: reason ? `${text}\n\n**Reason:** ${reason}` : text,
    blocks: [{ type: 'approval', props: { content: reason, options: DECISIONS } }],
    forkable: false,
    autoHide: true,
    asUser: true,
    asideContext: summary,
  });

  if (getCodexState(services, threadId as string)?.approvalMode === 'auto_review') {
    allowForSession(services, messageId, requestId, summary || 'tool request');
    return;
  }
  waitForApproval({ services, threadId }, { requestId, method, approvalMessageId: messageId as string, summary, reason });
}

/** Allows a request without the user, and says so on the message that shows it: it has nothing left to answer */
function allowForSession(services: Services, messageId: EntityId, requestId: number, asked: string): void {
  try {
    services.codex.respondToApproval(requestId, 'acceptForSession');
    services.chat.updateMessageState(messageId, {
      responseTimestamp: Date.now(),
      blockResponse: { approved: true, decision: 'acceptForSession' },
      asideText: `✓ Approved — ${asked}`,
    });
  } catch {
    // The app server is gone, and what it asked with it
    services.chat.updateMessageState(messageId, {
      responseTimestamp: Date.now(),
      blockResponse: { cancelled: true },
      asideText: `Cancelled — ${asked}`,
    });
  }
}

/** Puts the plan of a planning turn to the user, who may approve it or say what to change */
export function askAboutPlan({ services, threadId }: TurnContext, plan: string): void {
  const { messageId } = services.chat.sendBlockMessage({
    threadId,
    text: 'Codex has a plan — review and approve, or provide feedback to refine it.',
    blocks: [
      { type: 'markdown', props: { content: plan, label: 'Plan' } },
      { type: 'prompt', props: { content: 'Approve this plan, or suggest changes.' } },
      { type: 'text', props: { placeholder: 'Suggest changes to the plan...', multiline: true } },
      { type: 'approval', props: {
        options: [
          { label: 'Approve', variant: 'primary', flags: { decision: 'accept' } },
          { label: 'Deny', variant: 'neutral', flags: { decision: 'decline' } },
        ],
      } },
    ],
    forkable: false,
    autoHide: true,
    asUser: true,
  });
  waitForApproval({ services, threadId }, {
    requestId: -1, // sentinel: plan approval, not a server-side request
    method: 'plan/approval',
    approvalMessageId: messageId as string,
    summary: 'Plan approval',
  });
}

/** Keeps what is being asked on the thread, and tells the flow the turn waits */
function waitForApproval(
  { services, threadId }: Pick<TurnContext, 'services' | 'threadId'>,
  pendingApproval: NonNullable<CodexThreadState['pendingApproval']>,
): void {
  persistCodexState(services, threadId as string, { pendingApproval });
  services.emitter.tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT',
    eventType: 'cdx.stream.paused',
    payload: { threadId, method: pendingApproval.method, requestId: pendingApproval.requestId },
  });
}

/** What a request is for, as the user is asked it and in short */
function describeRequest(method: string, params: any): { text: string; summary: string } {
  if (method === 'item/commandExecution/requestApproval') {
    return { text: `Codex wants to run: \`${params.command || '?'}\``, summary: params.command || '' };
  }
  const files = requestedFiles(params);
  if (files.length === 0) return { text: 'Codex wants to modify files', summary: 'File changes' };
  return { text: `Codex wants to modify: ${files.map(file => `\`${file}\``).join(', ')}`, summary: files.join(', ') };
}

/** The files a request to change some names, in whichever way it lists them */
function requestedFiles(params: any): string[] {
  const listed = [params.changes, params.files].find(Array.isArray) as unknown[] | undefined;
  if (!listed) return typeof params.path === 'string' ? [params.path] : [];
  return listed
    .map(file => (typeof file === 'string' ? file : (file as { path?: unknown } | null)?.path))
    .filter((file): file is string => typeof file === 'string');
}
