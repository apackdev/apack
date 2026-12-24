// The Codex flow's tracks: which actions each event reaches, with which inputs.
// The Codex app server and the chat and threads services the actions drive are mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockService, startApp } from '@apackdev/testing/harness';
import type { Services } from '../../../../src/replaced/services.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { runFlow, type Ran } from '../../../_support/chat-flows.ts';

const actions = (ran: Ran[]) => ran.map(({ action }) => action);
const paramsOf = (ran: Ran[], action: string) => ran.find((one) => one.action === action)?.params;

beforeEach(async () => {
  mockService<Services, 'codex'>('codex', { ...turns, status: 'ready', respondToApproval: vi.fn(), start: vi.fn() });
  mockService<Services, 'chat'>('chat', { updateMessageState: vi.fn(), sendBlockMessage: vi.fn() });
  mockService<Services, 'threads'>('threads', { updateChatState: vi.fn() });
  await startApp({ systems: ['brain'] });
});

describe('codex flow routing', () => {
  it('pauses without requiring a mode payload', async () => {
    const ran = await runFlow('Codex', 'user.thread.pause', { threadId: 'Thread-1' });

    expect(actions(ran)).toEqual(['CDX: Pause Turn']);
    expect(paramsOf(ran, 'CDX: Pause Turn')).toEqual({ threadId: 'Thread-1' });
  });

  it('unqueues without requiring a mode payload', async () => {
    const ran = await runFlow('Codex', 'user.thread.unqueue', { threadId: 'Thread-1', messageId: 'Message-1' });

    expect(actions(ran)).toEqual(['CDX: Unqueue Message']);
    expect(paramsOf(ran, 'CDX: Unqueue Message')).toMatchObject({ messageId: 'Message-1' });
  });

  it.each([
    ['revert', 'CDX: Handle Revert'],
    ['summarize', 'CDX: Handle Summarize'],
    ['rewind', 'CDX: Handle Rewind Unsupported'],
  ])('routes a Codex %s through the pause step to %s', async (kind, handler) => {
    const ran = await runFlow('Codex', 'thread.revert', { agents: { codex: true }, kind, threadId: 'Thread-1', messageId: 'Message-1' });

    expect(actions(ran)).toEqual(['CDX: Pause Turn', handler]);
    expect(paramsOf(ran, handler)).toMatchObject({ threadId: 'Thread-1', messageId: 'Message-1' });
  });

  it("doesn't handle a revert of a thread without a Codex agent", async () => {
    const ran = await runFlow('Codex', 'thread.revert', { agents: { codex: false }, kind: 'revert', threadId: 'Thread-1' });
    expect(actions(ran)).toEqual([]);
  });

  it('routes Codex forks', async () => {
    const ran = await runFlow('Codex', 'thread.fork', { newThreadId: 'Thread-2', codexTurnsAfterFork: 2 });

    expect(actions(ran)).toEqual(['CDX: Handle Fork']);
    expect(paramsOf(ran, 'CDX: Handle Fork')).toMatchObject({ newThreadId: 'Thread-2', sourceTurnsAfterFork: 2 });
  });
});
