/**
 * What the CLI asks permission for, which with `--permission-prompt-tool stdio` is every tool outside the allowed list:
 * answered here where the thread's settings already say, and put to the user otherwise. The user's answer is sent back
 * by the `CC: Route Response` flow, from the `pendingControlRequest` kept on the thread.
 */

import type { ControlRequestLine } from '#features/code/be/services/claude-code/types.ts';
import type { QueryHandle } from '#features/code/be/services/claude-code/query.ts';
import type { TurnContext } from './turn-types.ts';
import type { TurnMessage } from './turn-message.ts';
import { isPlanFileWrite, DONT_BYPASS } from './auto-approve.ts';
import { parseAskUserQuestionInput } from './ask-user-question.ts';
import { createPlanDraft } from './plan-artifact.ts';
import { parseExitPlanModeInput, buildPlanApprovalContext } from './plan-approval.ts';
import { getClaudeState, persistClaudeState } from './thread-context.ts';
import { FILE_MUTATION_TOOLS } from './tool-tracking.ts';

/** The tool a `can_use_tool` request asks to run, and what with. Read from the CLI as it came, so either may be missing */
interface ToolRequest {
  subtype: string;
  tool_name: string;
  input: Record<string, unknown>;
}

export type ControlRequests = ReturnType<typeof createControlRequests>;

export function createControlRequests(ctx: TurnContext, handle: Pick<QueryHandle, 'respond'>, message: TurnMessage) {
  const { services, threadId } = ctx;
  const log = services.logger;
  let phase = ctx.phase;

  return {
    /** A `control_request` line */
    async asked(line: ControlRequestLine): Promise<void> {
      const requestId = line.request_id;
      const toolName = line.request.tool_name;
      if (typeof toolName !== 'string' || !toolName) {
        log.warn('control_request missing tool_name, denying', { requestId });
        handle.respond(requestId, { behavior: 'deny', message: 'Invalid request: missing tool_name' });
        return;
      }
      const request: ToolRequest = {
        subtype: line.request.subtype,
        tool_name: toolName,
        input: (line.request.input ?? {}) as Record<string, unknown>,
      };
      const allow = () => handle.respond(requestId, { behavior: 'allow', updatedInput: request.input });

      const settled = settledBy(ctx, phase, request);
      if (settled) {
        log.debug('auto-approved tool', { tool: toolName, by: settled });
        allow();
        return;
      }

      // Freeze the message so it stops showing "Working…"
      message.pauseForUser();

      const approvalMessageId = await askUser(ctx, request);
      // Ended while the question was being made, with nobody left to answer it to
      if (!services.cli.claudeCode.holdsTurn(ctx.claim)) return;
      if (!approvalMessageId) {
        allow();
        return;
      }
      log.debug('interactive block sent for control_request', { requestId, toolName, approvalMessageId });

      // Critical state: must be set before user can respond.
      persistClaudeState(services, threadId, {
        pendingControlRequest: { requestId, approvalMessageId, toolName, originalInput: request.input },
      });

      // After plan approval, the agent transitions to the edit phase.
      if (toolName === 'ExitPlanMode') phase = 'edit';
      message.goOnAfterUser(phase);
      // Emit to flow → CC: Stream Paused action updates artifact status.
      services.emitter.tell(
        { role: 'brain' },
        { type: 'TRIGGER_BRAIN_EVENT', eventType: 'cc.stream.paused', payload: { threadId, toolName } },
      );
    },

    /** A `control_cancel_request` line: the CLI no longer waits for the answer */
    withdrawn() {
      log.debug('control_cancel_request received, clearing pending state');
      persistClaudeState(services, threadId, { pendingControlRequest: undefined });
    },
  };
}

/** What already allows a request, if anything does. The thread's settings are read as they are now: they change mid-turn */
function settledBy({ services, threadId }: TurnContext, phase: string | undefined, request: ToolRequest): string | undefined {
  if (request.subtype !== 'can_use_tool') return undefined;
  if (phase === 'plan' && isPlanFileWrite(request.tool_name, request.input)) return 'planning';

  const state = getClaudeState(services, threadId as string);
  const mode = state?.permissionMode ?? 'acceptEdits';
  // The tools the user takes part in aren't permission prompts
  if (mode === 'bypassPermissions' && !DONT_BYPASS.has(request.tool_name)) return 'bypass';
  if (FILE_MUTATION_TOOLS.has(request.tool_name)) {
    if (state?.autoAcceptEdits) return 'the user, for this turn';
    if (mode === 'acceptEdits') return 'accepted edits';
  }
  return undefined;
}

/** Puts a request to the user, and gives the message that asks; nothing where there turns out to be nothing to ask */
async function askUser(ctx: TurnContext, request: ToolRequest): Promise<string | undefined> {
  if (request.tool_name === 'ExitPlanMode') return askAboutPlan(ctx, request.input);
  if (request.tool_name === 'AskUserQuestion') return askQuestions(ctx, request.input);

  return ctx.services.chat.sendBlockMessage({
    threadId: ctx.threadId,
    text: `Claude Code wants to run ${request.tool_name}`,
    blocks: [
      { type: 'prompt', props: { content: `Allow \`${request.tool_name}\`?` } },
      { type: 'tool-input', props: { toolName: request.tool_name, input: request.input } },
      {
        type: 'approval',
        props: { requireReason: false, allowReason: false, autoAcceptOption: FILE_MUTATION_TOOLS.has(request.tool_name) },
      },
    ],
    forkable: false,
    autoHide: true,
    asUser: true,
  }).messageId;
}

async function askAboutPlan(
  { services, threadId, claim, sessionCwd }: TurnContext,
  input: Record<string, unknown>,
): Promise<string | undefined> {
  const plan = parseExitPlanModeInput(input);
  // The git branch and its pull request head the plan, where they can be told
  let branch: string | undefined;
  let prNumber: string | undefined;
  try {
    branch = await services.cli.git.readCurrentBranch({ cwd: sessionCwd });
    const pr = await services.cli.github.findPRForBranch(branch, { cwd: sessionCwd });
    if (pr?.number) prNumber = String(pr.number);
  } catch {
    /* non-critical */
  }
  // The turn may have been ended meanwhile, and its plan is not to be approved
  if (!services.cli.claudeCode.holdsTurn(claim)) return undefined;
  createPlanDraft(services, threadId, plan.plan, undefined, { branch, prNumber });

  return services.chat.sendBlockMessage({
    threadId,
    text: 'Claude Code is ready to implement — review the plan and approve.',
    blocks: [
      { type: 'markdown', props: { content: buildPlanApprovalContext(plan), label: 'Plan' } },
      { type: 'prompt', props: { content: 'Approve this plan and start implementing?' } },
      {
        type: 'approval',
        props: {
          options: [
            { label: 'Yes, clear context and auto-accept edits', variant: 'primary', flags: { clearContext: true, autoAccept: true } },
            { label: 'Yes, auto-accept edits', variant: 'secondary', flags: { autoAccept: true } },
            { label: 'Deny', variant: 'neutral', flags: { approved: false } },
          ],
        },
      },
    ],
    forkable: false,
    autoHide: true,
    asUser: true,
  }).messageId;
}

function askQuestions({ services, threadId }: TurnContext, input: Record<string, unknown>): string | undefined {
  const { questions } = parseAskUserQuestionInput(input);
  if (questions.length === 0) return undefined;

  const title = questions[0].header || 'Select an option';
  return services.chat.sendQuestionBlock({
    threadId,
    text: title,
    prompt: title,
    questions: questions.map((q) => ({
      // The CLI takes an answer by the question's own text
      id: q.question,
      question: q.question,
      header: q.header,
      options: q.options.map((o) => ({ id: o.label, label: o.label, description: o.description || undefined })),
      multiSelect: q.multiSelect,
      allowCustom: true,
    })),
    forkable: false,
    autoHide: true,
    asUser: true,
  }).messageId;
}
