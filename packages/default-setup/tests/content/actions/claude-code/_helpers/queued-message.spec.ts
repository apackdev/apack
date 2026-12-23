import { expect, it } from 'vitest';
import { cliService } from '../../../../../src/features/code/be/services/cli.ts';
import { services } from '../../../../_support/script-services.ts';
import { enqueueMessage } from '../../../../../src/content/actions/claude-code/_helpers/thread-context.ts';
import { giveThreadBack } from '../../../../../src/content/actions/claude-code/_helpers/queued-message.ts';
import { claudeState, claudeThread, standInClaude } from '../../_support/stand-in-claude.ts';

it('takes nothing from the turn that has the thread now, when one that was ended before comes to its end', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { autoAcceptEdits: true });
  const { claimTurn, endTurn, hasTurn } = cliService.claudeCode;
  const ended = claimTurn(threadId)!;
  endTurn(threadId);
  claimTurn(threadId);
  enqueueMessage(services, threadId, { text: 'and then this' });

  expect(await giveThreadBack(services, ended)).toBe(false);

  expect(hasTurn(threadId)).toBe(true);
  expect(claudeState(threadId)).toMatchObject({ autoAcceptEdits: true, queuedMessage: { text: 'and then this' } });
  expect(claude.turns).toEqual([]);
  endTurn(threadId);
});
