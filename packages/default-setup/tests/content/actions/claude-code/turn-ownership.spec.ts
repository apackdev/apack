// A thread runs one turn at a time, from the moment its message is taken to the moment the turn is over: a message sent
// meanwhile waits for it, whether its process is running or only being started
import { expect, it, vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { Services } from '../../../../src/replaced/services.ts';
import { chatService } from '#features/threads/be/services/chat.ts';
import { action as compact } from '../../../../src/content/actions/claude-code/cc-compact.ts';
import { action as pauseTurn } from '../../../../src/content/actions/claude-code/pause-turn.ts';
import { action as reconcile } from '../../../../src/content/actions/claude-code/reconcile-state.ts';
import { claudeState, claudeThread, messageOf, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';

it('keeps a message sent while a turn is being started until that turn is over', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  claude.hold();
  const first = sendToClaude(threadId, 'first');
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));

  const second = await sendToClaude(threadId, 'second');

  expect(second.result).toEqual({ success: true, queued: true });
  expect(messageOf(threadId, second.messageId).status).toBe('queued');
  claude.launch();
  await first;
  expect(
    claude.turns.map((turn) => turn.killed),
    'the turn being started is the only one, and goes on',
  ).toEqual([false]);

  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.turns).toHaveLength(2));
  expect(claude.turns[1]!.options.prompt).toBe('second');
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(2));
});

it('starts nothing for a turn stopped while it was being started', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  claude.hold();
  const first = sendToClaude(threadId, 'first');
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));

  await pauseTurn({ threadId }, services);
  claude.launch();
  await first;

  expect(claude.turns[0]!.killed).toBe(true);
  expect(claudeState(threadId).chatState).toBe('idle');
  const next = await sendToClaude(threadId, 'second');
  expect(next.result).toMatchObject({ streaming: true });
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it.each([
  ['fork', { forkFrom: { sessionId: 'session-1', cliUuid: 'reply-1' } }],
  ['revert', { revertTo: { cliUuid: 'reply-1' } }],
])('leaves a %s to the next message when the turn it was for is stopped as it starts', async (_what, point) => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { sessionId: 'session-1', ...point });
  claude.hold();
  const first = sendToClaude(threadId, 'first');
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));
  await pauseTurn({ threadId }, services);
  claude.launch();
  await first;
  expect(claude.turns[0]!.killed).toBe(true);

  await sendToClaude(threadId, 'second');

  expect(claude.turns[1]!.options).toMatchObject({ resume: 'session-1', forkSession: true, resumeSessionAt: 'reply-1' });
  expect(Object.keys(claudeState(threadId))).not.toContain(Object.keys(point)[0]);
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('takes the next message on a thread whose turn ended with the app', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { isRunning: true, chatState: 'working' });

  expect((await sendToClaude(threadId, 'still there?')).result).toMatchObject({ streaming: true });
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('keeps a message sent while the conversation is compacted until that is done', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { sessionId: 'session-1' });
  const compacting = compact({ command: 'cc-compact', threadId }, services);
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));

  const sent = await sendToClaude(threadId, 'and then this');

  expect(sent.result).toEqual({ success: true, queued: true });
  claude.turns[0]!.finish('the summary');
  await compacting;
  expect(claude.turns[1]!.options.prompt).toBe('and then this');
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('stops a compaction the user stops', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { sessionId: 'session-1' });
  const compacting = compact({ command: 'cc-compact', threadId }, services);
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));
  await Promise.resolve();

  await pauseTurn({ threadId }, services);
  if (!claude.turns[0]!.killed) claude.turns[0]!.finish('the summary');

  expect(claude.turns[0]!.killed).toBe(true);
  expect(await compacting).toMatchObject({ text: 'Compaction stopped.' });
  expect(claudeState(threadId)).toMatchObject({ sessionId: 'session-1', chatState: 'idle' });
});

it('stops a compaction on a thread whose last turn ended with the app', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work', { sessionId: 'session-1', turnStage: 'running' });
  await reconcile({}, services);
  const compacting = compact({ command: 'cc-compact', threadId }, services);
  await vi.waitFor(() => expect(claude.turns).toHaveLength(1));
  await Promise.resolve();

  await pauseTurn({ threadId }, services);

  expect(await compacting).toMatchObject({ text: 'Compaction stopped.' });
  expect((await sendToClaude(threadId, 'and then this')).result).toMatchObject({ streaming: true });
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('gives the thread back when a turn could not be started', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  mockService<Services, 'chat'>('chat', {
    ...chatService,
    resolveReferences: vi
      .fn()
      .mockRejectedValueOnce(new Error('a file is gone'))
      .mockResolvedValue({ textPrefix: '', imageBlocks: [], addDirs: [] }),
  } as never);

  expect((await sendToClaude(threadId, 'first')).result).toMatchObject({ success: false, error: 'a file is gone' });
  expect((await sendToClaude(threadId, 'second')).result).toMatchObject({ streaming: true });
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it('sends what waited for a turn that could not be started', async () => {
  const claude = standInClaude();
  const threadId = claudeThread('/work');
  let fail: (error: Error) => void = () => {};
  const resolveReferences = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    )
    .mockResolvedValue({ textPrefix: '', imageBlocks: [], addDirs: [] });
  mockService<Services, 'chat'>('chat', { ...chatService, resolveReferences } as never);
  const first = sendToClaude(threadId, 'first');
  await vi.waitFor(() => expect(resolveReferences).toHaveBeenCalled());
  expect((await sendToClaude(threadId, 'second')).result).toMatchObject({ queued: true });

  fail(new Error('a file is gone'));
  await first;

  expect(claude.turns).toHaveLength(1);
  expect(claude.turns[0]!.options.prompt).toMatch(/second$/);
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});
