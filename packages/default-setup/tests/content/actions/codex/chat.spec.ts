import { vi, describe, expect, it } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { Services } from '../../../../src/replaced/services.ts';
import { threadCommands } from '../../../../src/features/threads/be/repository/index.ts';
import * as turns from '#features/code/be/services/codex/handle-store.ts';
import { action as codexChat } from '../../../../src/content/actions/codex/chat.ts';

// The action runs on the harness's services: a real thread in the in-memory database, with the Codex app server and
// the chat and threads services it drives mocked
function startCodex(resolved: { textPrefix: string; imageBlocks: unknown[]; addDirs: string[] }) {
  const { id } = threadCommands.create({ topic: 'Codex', instructions: '', tags: [] });
  const startTurn = vi.fn().mockResolvedValue({ turnId: 'turn-1' });
  const resolveReferences = vi.fn().mockResolvedValue(resolved);
  mockService<Services, 'codex'>('codex', {
    ...turns,
    status: 'ready',
    registerConsumer: vi.fn(),
    unregisterConsumer: vi.fn(),
    startThread: vi
      .fn()
      .mockResolvedValue({ threadId: 'codex-thread-1', cwd: '/work', model: 'the-default-model', reasoningEffort: 'high' }),
    resumeThread: vi.fn().mockResolvedValue({ threadId: 'codex-thread-1', model: 'the-default-model', reasoningEffort: 'high' }),
    startTurn,
    interruptTurn: vi.fn().mockResolvedValue(undefined),
  });
  mockService<Services, 'chat'>('chat', {
    sendBlockMessage: vi.fn().mockReturnValue({ messageId: 'Message-1' }),
    updateMessageState: vi.fn(),
    streamMessageText: vi.fn(),
    resolveReferences,
  });
  mockService<Services, 'threads'>('threads', { updateChatState: vi.fn() });
  return { threadId: id, startTurn, resolveReferences };
}

describe('Codex Chat', () => {
  it("puts what the user attached before their text, as Claude Code's chat does", async () => {
    const references = { context: [{ refType: 'note', refId: 'Note-1', shortCode: 'NOT-1', label: 'Plan' }] };
    const { threadId, startTurn, resolveReferences } = startCodex({
      textPrefix: '--- Note: Plan ---\nShip it\n---',
      imageBlocks: [],
      addDirs: [],
    });

    await codexChat({ threadId, text: 'what does the plan say?', references, cwdOverride: '/work' }, services);

    expect(resolveReferences).toHaveBeenCalledWith(references);
    const sent = startTurn.mock.calls[0]![0].input[0].text as string;
    expect(sent).toContain('--- Note: Plan ---\nShip it\n---\n\nwhat does the plan say?');
  });

  // The turn's model is a required part of its collaboration mode, and a thread the user chose none for has the server's
  it('plans in the plan phase, on the model the thread has', async () => {
    const { threadId, startTurn } = startCodex({ textPrefix: '', imageBlocks: [], addDirs: [] });
    await codexChat({ threadId, text: 'plan it', phase: 'plan', cwdOverride: '/work' }, services);
    expect(startTurn.mock.calls[0]![0].collaborationMode).toEqual({
      mode: 'plan',
      settings: { model: 'the-default-model', reasoning_effort: 'high', developer_instructions: null },
    });
  });

  it('plans on the model a resumed thread has', async () => {
    const { threadId, startTurn } = startCodex({ textPrefix: '', imageBlocks: [], addDirs: [] });
    threadCommands.update(threadId, { context: { codex: { threadId: 'codex-thread-1', cwd: '/work' } } });
    await codexChat({ threadId, text: 'plan it', phase: 'plan' }, services);
    expect(startTurn.mock.calls[0]![0].collaborationMode.settings.model).toBe('the-default-model');
  });

  it('builds again on a thread that was planning, which keeps its mode until it is given another', async () => {
    const { threadId, startTurn } = startCodex({ textPrefix: '', imageBlocks: [], addDirs: [] });
    await codexChat({ threadId, text: 'plan it', phase: 'plan', cwdOverride: '/work' }, services);
    turns.endTurn(threadId);
    await codexChat({ threadId, text: 'build it', phase: 'default' }, services);
    expect(startTurn.mock.calls[1]![0].collaborationMode.mode).toBe('default');
  });

  it('builds in the default phase', async () => {
    const { threadId, startTurn } = startCodex({ textPrefix: '', imageBlocks: [], addDirs: [] });
    await codexChat({ threadId, text: 'build it', phase: 'default', cwdOverride: '/work' }, services);
    expect(startTurn.mock.calls[0]![0].collaborationMode).toBeUndefined();
  });
});
