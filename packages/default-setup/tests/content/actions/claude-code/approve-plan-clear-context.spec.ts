// "Yes, clear context" implements the plan on a new thread, with its edits accepted unasked: they have to land where the
// plan was made, not wherever the code panel happens to be
import { expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import { cliService } from '../../../../src/features/code/be/services/cli.ts';
import { settingsOf } from '#generated/settings.ts';
import { chatCommands, chatQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { action as approve } from '../../../../src/content/actions/claude-code/approve-plan-clear-context.ts';
import { claudeState, claudeThread, messageOf, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';

const planOn = (threadId: any) =>
  chatCommands.createArtifact({
    artifactType: 'plan',
    title: 'The plan',
    content: { status: 'draft', notes: 'Rename the file' },
    threadId,
  });

it("implements the plan in the planning thread's folder, with its worktree setting and extra folders", async () => {
  settingsOf('code').set({ path: ['baseDirectory'], value: '/the-code-panel' });
  const claude = standInClaude();
  const threadId = claudeThread('/where-the-plan-was-made', { sessionId: 'session-1', useWorktree: true, additionalDirs: ['/shared'] });
  planOn(threadId);

  const { newThreadId } = (await approve({ threadId }, services)) as { newThreadId: any };

  expect(claude.turns[0]!.options).toMatchObject({ cwd: '/where-the-plan-was-made', worktree: true, permissionMode: 'acceptEdits' });
  expect(claude.turns[0]!.options.addDir).toContain('/shared');
  expect(claude.turns[0]!.options.resume, 'a session of its own').toBeUndefined();
  expect(claude.turns[0]!.options.prompt).toContain('Rename the file');
  expect(claudeState(newThreadId)).toMatchObject({ cwd: '/where-the-plan-was-made', useWorktree: true, additionalDirs: ['/shared'] });
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('ends the turn that was planning', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  await sendToClaude(threadId, 'plan it', { phase: 'plan' });
  planOn(threadId);

  await approve({ threadId }, services);

  expect(claude.turns[0]!.killed).toBe(true);
  expect(cliService.claudeCode.hasTurn(threadId)).toBe(false);
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('leaves nothing waiting on the thread the plan was made on, and says so of the message that did', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  await sendToClaude(threadId, 'plan it', { phase: 'plan' });
  planOn(threadId);
  const { messageId, result } = await sendToClaude(threadId, 'and one more thing');
  expect(result).toMatchObject({ queued: true });

  await approve({ threadId }, services);

  expect(messageOf(threadId, messageId).status).toBe('cancelled');
  expect(claudeState(threadId)).toMatchObject({ chatState: 'idle' });
  expect(claudeState(threadId).queuedMessage).toBeUndefined();
  const plan = chatQueries.threadData(threadId)!.artifacts!.find((artifact) => artifact.type === 'plan')!;
  expect(plan.content).toMatchObject({ status: 'approved' });
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});
