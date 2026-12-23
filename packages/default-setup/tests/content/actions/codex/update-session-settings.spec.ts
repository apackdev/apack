import { vi, describe, expect, it } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { Services } from '../../../../src/replaced/services.ts';
import { threadCommands, threadQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { action as updateSessionSettings } from '../../../../src/content/actions/codex/update-session-settings.ts';
import type { IdOf } from '@apackdev/sdk/define';

// The action runs on the harness's services: a real thread in the in-memory database, with the Codex
// app server and the chat and threads services it drives mocked
function createThread(codexState: Record<string, unknown>) {
  const { id } = threadCommands.create({ topic: 'Codex', instructions: '', tags: [] });
  threadCommands.update(id, { context: { codex: codexState } });
  const respondToApproval = vi.fn().mockResolvedValue(undefined);
  const updateMessageState = vi.fn();
  const updateChatState = vi.fn();
  mockService<Services, 'codex'>('codex', { respondToApproval });
  mockService<Services, 'chat'>('chat', { updateMessageState });
  mockService<Services, 'threads'>('threads', { updateChatState });
  return { threadId: id, respondToApproval, updateMessageState, updateChatState };
}

const codexState = (threadId: IdOf) => (threadQueries.byId(threadId)?.context as { codex?: Record<string, unknown> } | undefined)?.codex;

describe('CDX: Update Session Settings', () => {
  it('approves a pending Codex tool approval when switching to auto', async () => {
    const { threadId, respondToApproval, updateMessageState, updateChatState } = createThread({
      pendingRequests: [{ kind: 'approval', requestId: 0, messageId: 'approval-1', summary: 'ls' }],
    });

    const result = await updateSessionSettings({ threadId, approvalMode: 'auto_review' }, services);

    expect(result).toEqual({ success: true });
    expect(respondToApproval).toHaveBeenCalledWith(0, 'acceptForSession');
    expect(updateMessageState).toHaveBeenCalledWith(
      'approval-1',
      expect.objectContaining({
        blockResponse: { approved: true, decision: 'acceptForSession' },
      }),
    );
    expect(updateChatState).toHaveBeenCalledWith(threadId, 'working');
    const state = codexState(threadId);
    expect(state).toMatchObject({ approvalMode: 'auto_review' });
    expect(state?.pendingRequests).toBeUndefined();
  });

  it.each([
    ['a plan', { kind: 'plan', messageId: 'plan-1', summary: 'Plan approval' }],
    ['questions', { kind: 'questions', requestId: 0, messageId: 'questions-1', summary: 'Store', questions: [] }],
  ])('leaves %s to the user when switching to auto', async (_, pending) => {
    const { threadId, respondToApproval, updateMessageState, updateChatState } = createThread({ pendingRequests: [pending] });

    const result = await updateSessionSettings({ threadId, approvalMode: 'auto_review' }, services);

    expect(result).toEqual({ success: true });
    expect(respondToApproval).not.toHaveBeenCalled();
    expect(updateMessageState).not.toHaveBeenCalled();
    expect(updateChatState).not.toHaveBeenCalled();
    expect(codexState(threadId)).toMatchObject({
      approvalMode: 'auto_review',
      pendingRequests: [pending],
    });
  });
});
