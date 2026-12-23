// Turning a Codex thread back takes the app server a while, and a message sent meanwhile is one of the thread as it then is
import { describe, expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as revert } from '../../../../src/content/actions/codex/handle-revert.ts';
import { action as revertWithoutFiles } from '../../../../src/content/actions/codex/handle-rewind-unsupported.ts';
import { action as summarize } from '../../../../src/content/actions/codex/handle-summarize.ts';
import { action as pause } from '../../../../src/content/actions/codex/pause-turn.ts';
import { codexState, codexThread, sendToCodex, standInCodex } from '../_support/stand-in-codex.ts';

/** An app server that takes until `done` or `fail` to take turns off a thread */
function slowRollback() {
  let done!: () => void;
  let fail!: (error: Error) => void;
  const rolledBack = new Promise<void>((resolve, reject) => {
    done = resolve;
    fail = reject;
  });
  const rollback = vi.fn(() => rolledBack);
  return { codex: standInCodex({ rollback }), rollback, done, fail };
}

const params = (threadId: IdOf) => ({ threadId, messageId: 'ChatMessage-1', deletedTurnCount: 1 });

describe.each([
  ['reverting', revert],
  ['reverting, where files are not', revertWithoutFiles],
])('a message sent while %s', (_what, action) => {
  it('waits for the conversation to be turned back, and then runs', async () => {
    const { codex, rollback, done } = slowRollback();
    const threadId = codexThread({ threadId: 'codex-1' });
    const reverting = action(params(threadId), services);
    await vi.waitFor(() => expect(rollback).toHaveBeenCalled());

    expect(await sendToCodex(threadId, 'and now this')).toEqual({ success: true, queued: true });
    expect(codex.started).toEqual([]);

    done();
    expect(await reverting).toMatchObject({ success: true });
    expect(codex.started.map((turn) => turn.text)).toEqual([expect.stringContaining('and now this')]);
    turns.endTurn(threadId);
  });

  it('runs as well when the conversation could not be turned back', async () => {
    const { codex, rollback, fail } = slowRollback();
    const threadId = codexThread({ threadId: 'codex-1' });
    const reverting = action(params(threadId), services);
    await vi.waitFor(() => expect(rollback).toHaveBeenCalled());
    await sendToCodex(threadId, 'and now this');

    fail(new Error('the server is busy'));
    await reverting;

    expect(codex.started).toHaveLength(1);
    turns.endTurn(threadId);
  });
});

it('gives the thread back when nothing waited', async () => {
  standInCodex();
  const threadId = codexThread({ threadId: 'codex-1' });

  await revert(params(threadId), services);

  expect(turns.hasTurn(threadId)).toBe(false);
});

describe('a summary, while the turns after it are taken off', () => {
  it('keeps the thread, so what was sent meanwhile comes after it', async () => {
    const { codex, rollback, done } = slowRollback();
    const threadId = codexThread({ threadId: 'codex-1' });
    const summarizing = summarize(params(threadId), services);
    await vi.waitFor(() => expect(rollback).toHaveBeenCalled());
    await sendToCodex(threadId, 'and now this');

    done();
    expect(await summarizing).toMatchObject({ success: true, compacting: true });
    expect(codex.started).toEqual([]);

    codex.begin('turn-1');
    codex.say('item/agentMessage/delta', { itemId: 'said-1', delta: 'The summary' });
    codex.complete('turn-1');
    await vi.waitFor(() => expect(codex.started).toHaveLength(1));
    turns.endTurn(threadId);
  });

  it('is not asked for once the user stopped it', async () => {
    const compact = vi.fn(async () => {});
    let done!: () => void;
    const rollback = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        }),
    );
    standInCodex({ compact, rollback });
    const threadId = codexThread({ threadId: 'codex-1' });
    const summarizing = summarize(params(threadId), services);
    await vi.waitFor(() => expect(rollback).toHaveBeenCalled());

    await pause({ threadId }, services);
    done();

    expect(await summarizing).toMatchObject({ success: false, reason: 'the turn was ended' });
    expect(compact).not.toHaveBeenCalled();
    expect(turns.hasTurn(threadId)).toBe(false);
  });

  it('is asked for after a turn that was stopped as it was starting', async () => {
    const compact = vi.fn(async () => {});
    standInCodex({ compact });
    const threadId = codexThread({ threadId: 'codex-1', stopRequested: true });

    expect(await summarize(params(threadId), services)).toMatchObject({ success: true });

    expect(compact).toHaveBeenCalled();
    expect(codexState(threadId).stopRequested).toBeFalsy();
    turns.endTurn(threadId);
  });
});
