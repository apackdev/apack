import { describe, expect, it } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import { action as turnCompleted } from '../../../../src/content/actions/codex/turn-completed.ts';
import { codexState, codexThread, standInCodex } from '../_support/stand-in-codex.ts';

const goal = { objective: 'it works', status: 'active', tokenBudget: 500, tokensUsed: 100 };

describe('what a turn used of its goal', () => {
  it.each([
    ['since the last turn that was counted', { totalTokens: { input: 1000, output: 100 } }, { input: 1200, output: 150 }, 350],
    // Planning ends a turn without counting it, and is work on the goal all the same
    ['with what a turn nobody counted used since', { totalTokens: { input: 900, output: 100 } }, { input: 1200, output: 150 }, 450],
    ['and nothing of what a session begun elsewhere had used', {}, { input: 1200, output: 150 }, 350],
  ])('is counted %s', async (_, state, usage, tokensUsed) => {
    standInCodex();
    const threadId = codexThread({ threadId: 'codex-1', goal, ...state });

    await turnCompleted({ threadId, usage, tokensBefore: 1100 }, services);

    expect(codexState(threadId)).toMatchObject({ totalTokens: usage, goal: { status: 'active', tokensUsed } });
  });

  it('ends the goal once its budget is used', async () => {
    standInCodex();
    const threadId = codexThread({ threadId: 'codex-1', goal, totalTokens: { input: 1000, output: 100 } });

    await turnCompleted({ threadId, usage: { input: 1400, output: 100 }, tokensBefore: 1100 }, services);

    expect(codexState(threadId)).toMatchObject({ goal: { status: 'budget_limited', tokensUsed: 500 } });
  });
});
