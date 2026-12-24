// An action of the chat's reaches the app through `services`: it sends through services.emitter, logs
// through services.logger and writes through services.repository, all on the runtime the harness binds
import { expect, it, vi } from 'vitest';
import { mockService, startApp } from '@apackdev/testing/harness';
import { testRootEvents } from '@apackdev/sdk/testing';
import type { LogEvent } from '@apackdev/sdk/logger';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import type { Services } from '../../../src/replaced/services.ts';
import * as turns from '#features/code/be/services/claude-code/handle-store.ts';
import { START } from '#features/brain/be/words.ts';
import { runFlow } from '../../_support/chat-flows.ts';

it("pauses a running Claude Code turn: CC: Pause Turn's log entry and thread row", async () => {
  // No CLI process runs in the test
  mockService<Services, 'cli'>('cli', { claudeCode: turns } as never);
  mockService<Services, 'threads'>('threads', { updateChatState: vi.fn() });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const { id } = threadCommands.create({ topic: 'A running turn', instructions: '' });
  const threadId = id as IdOf;
  const app = await startApp({ systems: ['brain'] });
  await app.connect();
  // As it starts, the flow clears run state left over from a previous process: the turn starts after it
  await runFlow('Claude Code', START);
  threadCommands.update(threadId, { context: { claudeCode: { sessionId: 'session-1' } } });
  turns.claimTurn(threadId);

  const logs: LogEvent[] = [];
  const stopLogs = testRootEvents.onLog((event) => {
    logs.push(event);
  });
  const ran = await runFlow('Claude Code', 'user.thread.pause', { threadId }).finally(stopLogs);

  expect(ran.map(({ action }) => action)).toEqual(['CC: Pause Turn']);
  expect(logs).toContainEqual(
    expect.objectContaining({
      level: 'info',
      source: 'action:CC: Pause Turn',
    }),
  );
  const thread = threadQueries.byId(threadId) as { context?: { claudeCode?: Record<string, unknown> } };
  expect(thread.context?.claudeCode).toMatchObject({ sessionId: 'session-1', chatState: 'idle' });
  expect(turns.hasTurn(threadId)).toBe(false);
});
