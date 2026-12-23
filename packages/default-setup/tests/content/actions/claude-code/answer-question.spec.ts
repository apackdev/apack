// What the user answers a question of Claude's with, as the CLI is given it: by the question's own text, whichever of
// the options they took and whatever they wrote beside them
import { expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import { cliService } from '../../../../src/features/code/be/services/cli.ts';
import { action as answerQuestion } from '../../../../src/content/actions/claude-code/answer-question.ts';
import type { BlockResponse, QuestionAnswer } from '#features/threads/be/types.ts';
import { claudeState, claudeThread, messageOf, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';

const option = (label: string) => ({ label, description: `Take ${label}` });
const input = {
  questions: [
    { question: 'Which store?', header: 'Store', options: [option('SQLite'), option('Postgres')], multiSelect: false },
    { question: 'Which checks?', header: 'Checks', options: [option('Lint'), option('Types')], multiSelect: true },
  ],
};

/** A turn that asked the user its questions */
async function asked() {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  await sendToClaude(threadId, 'set it up');
  const turn = claude.turns[0]!;
  turn.say({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input } });
  await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeDefined());
  const answer = (answers: Record<string, QuestionAnswer>) =>
    answerQuestion({ threadId, requestId: 'r1', originalInput: input, response: { answers } satisfies BlockResponse }, services);
  return { claude, threadId, turn, answer };
}

const given = {
  'Which store?': { selected: ['Postgres'], words: 'with pgvector' },
  'Which checks?': { selected: ['Lint', 'Types'] },
};

it('is sent back by each question, the options first and the words after them', async () => {
  const { threadId, turn, answer } = await asked();
  const message = messageOf(threadId, claudeState(threadId).pendingControlRequest.approvalMessageId);
  expect(message.blocks[0].props.questions.map(({ id }: { id: string }) => id)).toEqual(Object.keys(given));

  await answer(given);

  const answers = { 'Which store?': 'Postgres, with pgvector', 'Which checks?': 'Lint, Types' };
  expect(turn.responses).toEqual([{ requestId: 'r1', response: { behavior: 'allow', updatedInput: { ...input, answers } } }]);
  expect(claudeState(threadId)).toMatchObject({ chatState: 'working' });
  expect(claudeState(threadId).pendingControlRequest).toBeUndefined();
  turn.finish();
});

it('goes on with the conversation when the process that asked is gone', async () => {
  const { claude, turn, threadId, answer } = await asked();
  turn.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  await vi.waitFor(() => expect(cliService.claudeCode.getHandle(threadId)).toBeUndefined());

  await answer({ 'Which store?': { selected: [], words: 'a file' } });

  expect(claude.turns).toHaveLength(2);
  expect(claude.turns[1]!.options.prompt).toContain('a file');
  claude.turns[1]!.finish();
});
