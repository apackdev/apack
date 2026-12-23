import { vi, describe, expect, it } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { Services } from '../../../../src/replaced/services.ts';
import { threadCommands, chatCommands } from '../../../../src/features/threads/be/repository/index.ts';
import { action as handleRevert } from '../../../../src/content/actions/claude-code/handle-revert.ts';
import { action as handleRewind } from '../../../../src/content/actions/claude-code/handle-rewind.ts';
import * as turns from '#features/code/be/services/claude-code/handle-store.ts';
import { claudeThread, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';
import type { IdOf } from '@apackdev/sdk/define';

// The action runs on the harness's services: a real thread and messages in the in-memory database,
// with the CLI and the chat, threads, settings and artifact services it drives mocked
async function createServices(viewSessionResult: unknown[] | Error = [], sendBlockMessage = vi.fn()) {
  const { id: threadId } = threadCommands.create({ topic: 'Revert', instructions: '', tags: ['claude-code'] });
  threadCommands.update(threadId, { context: { claudeCode: { sessionId: 'session-1', cwd: '/project' } } });
  chatCommands.addMessage({ threadId, sender: 'user', text: 'hello' });
  const assistant = chatCommands.addMessage({ threadId, sender: 'assistant', text: 'hi', context: { cliUuid: 'uuid-1' } });

  mockService<Services, 'cli'>('cli', {
    claudeCode: {
      ...turns,
      viewSession: vi.fn(async () => {
        if (viewSessionResult instanceof Error) throw viewSessionResult;
        return viewSessionResult;
      }),
    } as never,
  });
  mockService<Services, 'chat'>('chat', { updateMessageState: vi.fn(), sendBlockMessage });
  const updateChatState = vi.fn();
  mockService<Services, 'threads'>('threads', { updateChatState });
  mockService<Services, 'artifact'>('artifact', {
    findOrCreateByType: vi.fn(() => ({ artifactId: 'Artifact-art-1' as IdOf, created: true })),
  });
  const warn = vi.fn();
  mockService<Services, 'logger'>('logger', { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() });
  return { threadId, messageId: assistant.id, updateChatState, warn };
}

describe('CC: Handle Revert', () => {
  it('reverts with valid cliUuid when viewSession confirms it', async () => {
    const { threadId, messageId, updateChatState } = await createServices([{ type: 'assistant', uuid: 'uuid-1' }]);

    const result = await handleRevert({ threadId, messageId }, services);

    expect(result).toMatchObject({
      success: true,
      cliUuid: 'uuid-1',
    });
    expect(updateChatState).toHaveBeenLastCalledWith(threadId, 'idle');
  });

  it('clears cliUuid when viewSession shows UUID not in session (post-compaction)', async () => {
    const { threadId, messageId, updateChatState } = await createServices([]);

    const result = await handleRevert({ threadId, messageId }, services);

    expect(result).toMatchObject({
      success: true,
      cliUuid: undefined,
    });
    expect(updateChatState).toHaveBeenLastCalledWith(threadId, 'idle');
  });

  it('clears cliUuid when viewSession throws', async () => {
    const { threadId, messageId, warn } = await createServices(new Error('JSONL not found'));

    const result = await handleRevert({ threadId, messageId }, services);

    expect(result).toMatchObject({
      success: true,
      cliUuid: undefined,
    });
    expect(warn).toHaveBeenCalledWith(
      '[revert] could not validate cliUuid against session JSONL',
      expect.objectContaining({ cliUuid: 'uuid-1' }),
    );
  });
});

describe('a message sent while a thread is turned back', () => {
  /** What the CLI is asked, answered once it is let go */
  function slowly<T>(answer: T) {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { asked: vi.fn(() => opened.then(() => answer)), open };
  }

  /** A thread with a reply to go back to, on a CLI that takes its time over reading a session and restoring files */
  function slowThread() {
    const session = slowly([{ type: 'assistant', uuid: 'uuid-1' }]);
    const files = slowly({ exitCode: 0, stdout: 'Files rewound to state at message uuid-0', stderr: '' });
    const claude = standInClaude({ cli: { viewSession: session.asked, exec: files.asked } as never });
    const threadId = claudeThread('/project', { sessionId: 'session-1' });
    const { id: messageId } = chatCommands.addMessage({
      threadId,
      sender: 'user',
      text: 'hello',
      context: { cliUuid: 'uuid-0' },
    });
    chatCommands.addMessage({ threadId, sender: 'assistant', text: 'hi', context: { cliUuid: 'uuid-1' } });
    return { claude, session, files, params: { threadId, messageId, userCliUuid: 'uuid-0' }, threadId };
  }

  it('waits for it, and runs from the reply it was turned back to', async () => {
    const { claude, session, params, threadId } = slowThread();
    const reverting = handleRevert(params, services);
    await vi.waitFor(() => expect(session.asked).toHaveBeenCalled());

    expect((await sendToClaude(threadId, 'and now this')).result).toEqual({ success: true, queued: true });
    expect(claude.turns).toEqual([]);

    session.open();
    expect(await reverting).toMatchObject({ success: true, cliUuid: 'uuid-1' });
    expect(claude.turns.map((turn) => turn.options)).toEqual([expect.objectContaining({ resumeSessionAt: 'uuid-1', forkSession: true })]);
    turns.endTurn(threadId);
  });

  it('waits for the files to be restored too', async () => {
    const { claude, session, files, params, threadId } = slowThread();
    const rewinding = handleRewind(params, services);
    session.open();
    await vi.waitFor(() => expect(files.asked).toHaveBeenCalled());

    expect((await sendToClaude(threadId, 'and now this')).result).toEqual({ success: true, queued: true });
    expect(claude.turns).toEqual([]);

    files.open();
    expect(await rewinding).toEqual({ success: true, filesRestored: true });
    expect(claude.turns.map((turn) => turn.options)).toEqual([expect.objectContaining({ resumeSessionAt: 'uuid-1', forkSession: true })]);
    turns.endTurn(threadId);
  });

  it('finds the thread free once nothing is left to do', async () => {
    const { session, files, params, threadId } = slowThread();
    session.open();
    files.open();

    await handleRevert(params, services);
    expect(turns.hasTurn(threadId)).toBe(false);
    await handleRewind(params, services);
    expect(turns.hasTurn(threadId)).toBe(false);
  });
});
