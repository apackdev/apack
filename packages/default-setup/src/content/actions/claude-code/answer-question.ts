/**
 * CC: Answer Question — sends the user's answer(s) to an AskUserQuestion
 * back to the CLI and resumes streaming.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import type { BlockResponse, QuestionAnswer } from '#features/threads/be/types.ts';
import { persistClaudeState, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Answer Question',
  description: 'Sends AskUserQuestion answers to the CLI and resumes streaming.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    requestId: { type: 'string', description: 'CLI control_request ID', required: true },
    originalInput: { type: 'object', description: 'Original tool input from the control_request', required: false },
    response: { type: 'object', description: 'What the question block was answered with', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, requestId, originalInput, response } = params as {
    threadId: string;
    requestId: string;
    originalInput?: Record<string, unknown>;
    response: BlockResponse;
  };

  if (!threadId || !requestId) return { success: false, reason: 'missing threadId or requestId' };

  // Each by its question's text, which is what the block was given as its id
  const given = typeof response === 'object' && 'answers' in response ? response.answers : {};
  const answers = Object.fromEntries(Object.entries(given).map(([question, answer]) => [question, inOneLine(answer)]));

  const handle = services.cli.claudeCode.getHandle(threadId);

  // Post-restart fallback: CLI process is gone but the user answered the
  // pending question. Resume the session with the answer as prompt text.
  if (!handle) {
    persistClaudeState(services, threadId, { pendingControlRequest: undefined });
    await services.action.executeIfFound('Claude Code Chat', {
      threadId,
      text: Object.values(answers).join(', ') || 'continue',
    });
    return { success: true, resumed: true };
  }

  const updatedInput = { ...originalInput, answers };
  handle.respond(requestId, { behavior: 'allow', updatedInput });

  persistClaudeState(services, threadId, { pendingControlRequest: undefined });
  updateChatState(services, threadId as EntityId, 'working');

  return { success: true };
}

/** An answer as the CLI takes it: the options by their labels, and the user's own words after them */
const inOneLine = ({ selected, words }: QuestionAnswer): string => [...selected, ...(words ? [words] : [])].join(', ');
